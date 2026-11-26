'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  Link as LinkIcon,
  Table as TableIcon,
  Image as ImageIcon,
  RemoveFormatting,
  Undo2,
  Redo2,
  CheckCircle2,
  Cloud,
  AlertCircle,
  Eye,
  Settings2,
  X,
  Upload,
  Sparkles,
  Save,
  Laptop,
  Smartphone,
  Tablet,
  Globe,
  Tag,
  Calendar,
  Clock,
  User,
  ArrowLeft,
  ChevronRight,
  BookOpen,
} from 'lucide-react';
import { BlogPostItem, BlogPostType, BlogArticleTemplate } from '@/lib/cms/types';
import { uploadCmsImage, saveBlogPost, unpublishBlogPost, DEFAULT_ORGANISATION_ID } from '@/lib/cms/egertonCmsService';
import { sanitizeArticleHtml } from '@/lib/cms/blogSanitizer';
import GalleryPickerModal from '@/components/cms/gallery/GalleryPickerModal';

interface GoogleDocsBlogEditorProps {
  initialPost?: BlogPostItem | null;
  userEmail?: string;
  orgId?: string;
  onSave: (savedPost: BlogPostItem) => void;
  onClose: () => void;
}

export default function GoogleDocsBlogEditor({
  initialPost,
  userEmail,
  orgId = DEFAULT_ORGANISATION_ID,
  onSave,
  onClose,
}: GoogleDocsBlogEditorProps) {
  const [activeStep, setActiveStep] = useState<'content' | 'metadata' | 'seo' | 'preview'>('content');

  const [post, setPost] = useState<BlogPostItem>(() => {
    if (initialPost) {
      // If there are pending draft changes, load draftContent over the post
      if (initialPost.hasDraftChanges && initialPost.draftContent) {
        return {
          ...initialPost,
          ...initialPost.draftContent,
        };
      }
      return { ...initialPost };
    }

    const now = new Date().toISOString();
    return {
      id: `post-${Date.now()}`,
      slug: '',
      title: 'Untitled Cruiser Chronicle',
      subtitle: '',
      excerpt: '',
      content:
        '<h2>Embarking on the Expedition</h2><p>Begin documenting your ride, technical maintenance insights, or campus cycling community chronicles here...</p>',
      coverImage: '',
      coverImageAlt: 'Egerton Campus Cruisers trail excursion',
      category: 'Trail Guides',
      authorName: 'Cruiser Route Marshal',
      authorRole: 'Senior Ride Captain',
      authorAvatar: '',
      publishDate: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      readTime: '4 min read',
      isFeatured: false,
      status: 'draft',
      postType: 'Story',
      template: 'default',
      tags: ['Mau Forest', 'Campus Trails', 'Community'],
      seoTitle: '',
      seoDescription: '',
      updatedAt: now,
    };
  });

  const [cloudStatus, setCloudStatus] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved');
  const [wordCount, setWordCount] = useState(0);
  const [charCount, setCharCount] = useState(0);

  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingInline, setUploadingInline] = useState(false);
  const [galleryPickerTarget, setGalleryPickerTarget] = useState<'cover' | 'avatar' | null>(null);
  const [newTagInput, setNewTagInput] = useState('');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  // Modals for link & inline image
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [showImageModal, setShowImageModal] = useState(false);
  const [inlineImageUrl, setInlineImageUrl] = useState('');
  const [inlineImageCaption, setInlineImageCaption] = useState('');
  const [inlineImageAlt, setInlineImageAlt] = useState('');

  const editorRef = useRef<HTMLDivElement>(null);
  const isInitialMount = useRef(true);
  const savedSelectionRef = useRef<Range | null>(null);

  useEffect(() => {
    if (editorRef.current && isInitialMount.current) {
      editorRef.current.innerHTML = post.content || '';
      updateCounters(editorRef.current.innerText || '');
      isInitialMount.current = false;
    }
  }, []);

  const updateCounters = (text: string) => {
    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    setWordCount(words);
    setCharCount(trimmed.length);

    const minutes = Math.max(1, Math.ceil(words / 200));
    setPost((prev) => ({ ...prev, readTime: `${minutes} min read` }));
  };

  const handleEditorContentChange = () => {
    if (!editorRef.current) return;
    const html = editorRef.current.innerHTML;
    const text = editorRef.current.innerText || '';
    updateCounters(text);

    setPost((prev) => ({ ...prev, content: html }));
    setCloudStatus('unsaved');
  };

  /**
   * Save selection range before opening modal dialogs
   */
  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      savedSelectionRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    if (savedSelectionRef.current && window.getSelection) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(savedSelectionRef.current);
    }
  };

  /**
   * Safe document formatting execution
   */
  const execFormat = (command: string, value: string | undefined = undefined) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand(command, false, value);
    handleEditorContentChange();
  };

  const handleHeadingChange = (tag: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    if (tag === 'p') {
      document.execCommand('formatBlock', false, '<p>');
    } else {
      document.execCommand('formatBlock', false, `<${tag}>`);
    }
    handleEditorContentChange();     
  };

  const handleBlockquote = () => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand('formatBlock', false, '<blockquote>');
    handleEditorContentChange();
  };

  /**
   * Paste Handler: intercepts clipboard data and sanitizes HTML cleanly
   */
  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const htmlData = e.clipboardData.getData('text/html');
    const textData = e.clipboardData.getData('text/plain');

    let cleanSnippet = '';
    if (htmlData) {
      cleanSnippet = sanitizeArticleHtml(htmlData);
    } else if (textData) {
      // Split by double line breaks into paragraphs
      const paragraphs = textData.split(/\r?\n\r?\n/);
      cleanSnippet = paragraphs
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `<p>${p.replace(/\r?\n/g, '<br>')}</p>`)
        .join('');
    }

    if (cleanSnippet) {
      document.execCommand('insertHTML', false, cleanSnippet);
      handleEditorContentChange();
    }
  };

  const openInsertLink = () => {
    saveSelection();
    setLinkUrl('');
    setShowLinkModal(true);
  };

  const applyInsertLink = () => {
    setShowLinkModal(false);
    restoreSelection();
    if (linkUrl.trim()) {
      execFormat('createLink', linkUrl.trim());
    }
  };

  const openInsertImage = () => {
    saveSelection();
    setInlineImageUrl('');
    setInlineImageCaption('');
    setInlineImageAlt('');
    setShowImageModal(true);
  };

  const applyInsertImage = () => {
    setShowImageModal(false);
    restoreSelection();
    if (!inlineImageUrl.trim()) return;

    const figHtml = `
      <figure class="my-6">
        <img src="${inlineImageUrl.trim()}" alt="${inlineImageAlt.trim() || 'Article illustration'}" class="w-full rounded-2xl shadow-sm border border-[#E2E5E2]" />
        ${
          inlineImageCaption.trim()
            ? `<figcaption class="text-center text-xs text-[#68736F] italic mt-2">${inlineImageCaption.trim()}</figcaption>`
            : ''
        }
      </figure>
      <p><br></p>
    `;

    if (editorRef.current) {
      editorRef.current.focus();
      document.execCommand('insertHTML', false, figHtml);
      handleEditorContentChange();
    }
  };

  const handleInlineImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploadingInline(true);
      const res = await uploadCmsImage(file, 'blog_inline', undefined, orgId);
      setInlineImageUrl(res.downloadUrl);
      setInlineImageAlt(file.name);
    } catch (err: any) {
      alert('Upload failed: ' + err?.message);
    } finally {
      setUploadingInline(false);
      e.target.value = '';
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploadingCover(true);
      const res = await uploadCmsImage(file, 'blog_covers', undefined, orgId);
      setPost((prev) => ({
        ...prev,
        coverImage: res.downloadUrl,
        coverImageAlt: file.name,
      }));
      setCloudStatus('unsaved');
    } catch (err: any) {
      alert('Cover upload failed: ' + err?.message);
    } finally {
      setUploadingCover(false);
    }
  };

  const handleInsertTable = () => {
    const tableHtml = `
      <table class="w-full my-6 border-collapse border border-[#E2E5E2] text-sm">
        <thead>
          <tr class="bg-stone-50 font-semibold text-[#17201D]">
            <th class="border border-[#E2E5E2] p-2.5 text-left">Segment / Item</th>
            <th class="border border-[#E2E5E2] p-2.5 text-left">Distance / Elevation</th>
            <th class="border border-[#E2E5E2] p-2.5 text-left">Trail Surface Notes</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="border border-[#E2E5E2] p-2.5">Kilimo Hall Archway</td>
            <td class="border border-[#E2E5E2] p-2.5">0.0 km • 2,250m</td>
            <td class="border border-[#E2E5E2] p-2.5">Paved student boulevard</td>
          </tr>
          <tr>
            <td class="border border-[#E2E5E2] p-2.5">Botanical Garden Boundary</td>
            <td class="border border-[#E2E5E2] p-2.5">3.8 km • +45m</td>
            <td class="border border-[#E2E5E2] p-2.5">Compacted volcanic gravel singletrack</td>
          </tr>
        </tbody>
      </table>
      <p><br></p>
    `;
    if (editorRef.current) {
      editorRef.current.focus();
      document.execCommand('insertHTML', false, tableHtml);
      handleEditorContentChange();
    }
  };

  const handleAddTag = () => {
    const trimmed = newTagInput.trim();
    if (trimmed && !(post.tags || []).includes(trimmed)) {
      setPost((prev) => ({ ...prev, tags: [...(prev.tags || []), trimmed] }));
      setNewTagInput('');
      setCloudStatus('unsaved');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setPost((prev) => ({
      ...prev,
      tags: (prev.tags || []).filter((t) => t !== tagToRemove),
    }));
    setCloudStatus('unsaved');
  };

  const regenerateSlug = () => {
    const slug = post.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '');
    setPost((prev) => ({ ...prev, slug }));
    setCloudStatus('unsaved');
  };

  /**
   * Save Draft or Publish Live
   */
  const handleSaveArticle = async (publish: boolean) => {
    if (!post.title.trim()) {
      alert('Please enter an article title.');
      setActiveStep('content');
      return;
    }

    let finalSlug = post.slug?.trim();
    if (!finalSlug) {
      finalSlug = post.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '');
    }

    try {
      setCloudStatus('saving');
      const preparedPost: BlogPostItem = {
        ...post,
        slug: finalSlug,
      };

      const saved = await saveBlogPost(preparedPost, userEmail, orgId, publish);
      setPost(saved);
      setCloudStatus('saved');
      onSave(saved);

      alert(
        publish
          ? 'Article published live to public website at /egerton/blog/' + finalSlug
          : 'Article draft saved privately.'
      );
    } catch (err: any) {
      console.error('[GoogleDocsBlogEditor] Save failed:', err);
      setCloudStatus('error');
      alert('Save failed: ' + (err?.message || 'Unknown error'));
    }
  };

  const handleUnpublishArticle = async () => {
    if (!confirm('Unpublish this article? It will be removed from the public website immediately.')) {
      return;
    }

    try {
      setCloudStatus('saving');
      const unpublished = await unpublishBlogPost(post.id, userEmail, orgId);
      if (unpublished) {
        setPost(unpublished);
        setCloudStatus('saved');
        onSave(unpublished);
        alert('Article unpublished. It is now saved as a draft.');
      }
    } catch (err: any) {
      console.error('[GoogleDocsBlogEditor] Unpublish failed:', err);
      setCloudStatus('error');
      alert('Unpublish failed: ' + err?.message);
    }
  };

  const handleClose = () => {
    if (cloudStatus === 'unsaved') {
      if (!confirm('You have unsaved changes. Discard and return to articles?')) {
        return;
      }
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex flex-col overflow-hidden text-[#17201D] font-sans">
      {/* ── 1. TOP CONTROL BAR ── */}
      <header className="h-16 bg-white border-b border-[#E2E5E2] px-4 sm:px-6 flex items-center justify-between shrink-0 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-[#68736F] hover:text-[#17201D] transition-colors cursor-pointer"
            title="Return to Articles Listing"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <input
              type="text"
              value={post.title}
              onChange={(e) => {
                setPost((prev) => ({ ...prev, title: e.target.value }));
                setCloudStatus('unsaved');
              }}
              className="bg-transparent border-b border-transparent hover:border-stone-300 focus:border-[#087F5B] font-semibold text-sm sm:text-base text-[#17201D] outline-none px-1 py-0.5 max-w-[200px] sm:max-w-md truncate"
              placeholder="Article Headline..."
            />
            <div className="flex items-center gap-2 text-[11px] text-[#68736F] px-1">
              <span
                className={`w-2 h-2 rounded-full ${
                  post.status === 'published' ? 'bg-[#087F5B]' : 'bg-[#F47A20]'
                }`}
              />
              <span className="font-semibold uppercase tracking-wider text-[10px]">
                {post.status === 'published' ? 'Live Published' : 'Draft'}
              </span>
              <span>•</span>
              <span>{post.readTime}</span>
              <span>•</span>
              <span>{wordCount} words</span>
            </div>
          </div>
        </div>

        {/* Step Navigation Tabs */}
        <div className="hidden md:flex items-center gap-1 bg-stone-100 p-1 rounded-xl">
          {[
            { id: 'content', label: '1. Narrative & Media' },
            { id: 'metadata', label: '2. Editorial Details' },
            { id: 'seo', label: '3. Slug & SEO' },
            { id: 'preview', label: '4. Live Preview' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveStep(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeStep === tab.id
                  ? 'bg-white text-[#087F5B] shadow-xs'
                  : 'text-[#68736F] hover:text-[#17201D]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          {post.status === 'published' && (
            <button
              type="button"
              onClick={handleUnpublishArticle}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold cursor-pointer"
            >
              <span>Unpublish</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleSaveArticle(false)}
            disabled={cloudStatus === 'saving'}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold cursor-pointer shadow-xs disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5 text-[#F47A20]" />
            <span>Save Draft</span>
          </button>

          <button
            type="button"
            onClick={() => handleSaveArticle(true)}
            disabled={cloudStatus === 'saving'}
            className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold uppercase tracking-wider cursor-pointer shadow-xs transition-colors disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Publish Live</span>
          </button>
        </div>
      </header>

      {/* Mobile Step Bar */}
      <div className="md:hidden flex items-center justify-around bg-stone-50 border-b border-[#E2E5E2] py-2 px-2 shrink-0">
        {[
          { id: 'content', label: '1. Narrative' },
          { id: 'metadata', label: '2. Details' },
          { id: 'seo', label: '3. SEO' },
          { id: 'preview', label: '4. Preview' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveStep(tab.id as any)}
            className={`text-xs font-semibold px-2 py-1 rounded-md ${
              activeStep === tab.id ? 'bg-[#087F5B] text-white' : 'text-stone-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── 2. MAIN BODY PANELS ── */}
      <div className="flex-1 overflow-y-auto bg-[#F8F9FA] p-4 sm:p-6 lg:p-8">
        <div className="max-w-4xl mx-auto">
          {/* STEP 1: CONTENT & NARRATIVE */}
          {activeStep === 'content' && (
            <div className="space-y-6">
              {/* Cover Image Uploader */}
              <div className="bg-white border border-[#E2E5E2] rounded-2xl p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#17201D]">
                    Article Cover Photograph
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setGalleryPickerTarget('cover')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer transition-colors"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Choose from Gallery</span>
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingCover ? 'Optimizing...' : 'Upload Cover'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleCoverUpload}
                        disabled={uploadingCover}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="relative h-60 w-full rounded-xl overflow-hidden bg-stone-100 border border-stone-200 flex items-center justify-center">
                  {post.coverImage ? (
                    <img src={post.coverImage} alt={post.coverImageAlt || ''} className="w-full h-full object-cover" />
                  ) : (
                    <div className="text-center space-y-1 text-stone-400">
                      <ImageIcon className="w-8 h-8 mx-auto" />
                      <p className="text-xs font-medium">No cover image selected yet — pick from Gallery or upload</p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={post.coverImage}
                    onChange={(e) => {
                      setPost((prev) => ({ ...prev, coverImage: e.target.value }));
                      setCloudStatus('unsaved');
                    }}
                    placeholder="Cover Image URL (https://...)"
                    className="w-full bg-stone-50 border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D] outline-none"
                  />
                  <input
                    type="text"
                    value={post.coverImageAlt || ''}
                    onChange={(e) => {
                      setPost((prev) => ({ ...prev, coverImageAlt: e.target.value }));
                      setCloudStatus('unsaved');
                    }}
                    placeholder="Cover Image Alt Text (for accessibility)"
                    className="w-full bg-stone-50 border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D] outline-none"
                  />
                </div>
              </div>

              {/* Excerpt / Lead Paragraph */}
              <div className="bg-white border border-[#E2E5E2] rounded-2xl p-5 shadow-xs space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-[#17201D] block">
                  Lead Excerpt / Summary
                </label>
                <textarea
                  rows={2}
                  value={post.excerpt}
                  onChange={(e) => {
                    setPost((prev) => ({ ...prev, excerpt: e.target.value }));
                    setCloudStatus('unsaved');
                  }}
                  placeholder="Compelling 2-3 sentence overview of this story..."
                  className="w-full bg-stone-50 border border-[#E2E5E2] rounded-xl p-3 text-xs sm:text-sm text-[#17201D] outline-none focus:border-[#087F5B]"
                />
              </div>

              {/* Rich Text Editor Canvas */}
              <div className="bg-white border border-[#E2E5E2] rounded-2xl shadow-xs overflow-hidden">
                {/* Sticky Toolbar */}
                <div className="sticky top-0 z-20 bg-stone-50 border-b border-[#E2E5E2] p-2 flex flex-wrap items-center gap-1">
                  <select
                    onChange={(e) => handleHeadingChange(e.target.value)}
                    className="bg-white border border-[#E2E5E2] rounded-lg px-2.5 py-1 text-xs text-[#17201D] font-semibold outline-none cursor-pointer"
                  >
                    <option value="p">Paragraph</option>
                    <option value="h1">Heading 1</option>
                    <option value="h2">Heading 2</option>
                    <option value="h3">Heading 3</option>
                  </select>

                  <div className="h-4 w-px bg-stone-300 mx-1" />

                  <button
                    type="button"
                    onClick={() => execFormat('bold')}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Bold"
                  >
                    <Bold className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execFormat('italic')}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Italic"
                  >
                    <Italic className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execFormat('underline')}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Underline"
                  >
                    <Underline className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execFormat('strikeThrough')}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Strikethrough"
                  >
                    <Strikethrough className="w-4 h-4" />
                  </button>

                  <div className="h-4 w-px bg-stone-300 mx-1" />

                  <button
                    type="button"
                    onClick={() => execFormat('insertUnorderedList')}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Bullet List"
                  >
                    <List className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execFormat('insertOrderedList')}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Numbered List"
                  >
                    <ListOrdered className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleBlockquote}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Blockquote"
                  >
                    <Quote className="w-4 h-4" />
                  </button>

                  <div className="h-4 w-px bg-stone-300 mx-1" />

                  <button
                    type="button"
                    onClick={openInsertLink}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Insert Link"
                  >
                    <LinkIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={openInsertImage}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Insert Inline Image"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleInsertTable}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Insert Table"
                  >
                    <TableIcon className="w-4 h-4" />
                  </button>

                  <div className="h-4 w-px bg-stone-300 mx-1" />

                  <button
                    type="button"
                    onClick={() => execFormat('removeFormat')}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Clear Formatting"
                  >
                    <RemoveFormatting className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execFormat('undo')}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Undo"
                  >
                    <Undo2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execFormat('redo')}
                    className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-700 cursor-pointer"
                    title="Redo"
                  >
                    <Redo2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Editable Surface */}
                <div
                  ref={editorRef}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={handleEditorContentChange}
                  onPaste={handlePaste}
                  className="min-h-[460px] p-6 sm:p-10 outline-none text-[#242821] text-base leading-relaxed prose prose-stone max-w-none focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* STEP 2: EDITORIAL DETAILS */}
          {activeStep === 'metadata' && (
            <div className="bg-white border border-[#E2E5E2] rounded-2xl p-6 sm:p-8 space-y-6 shadow-xs">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] border-b border-[#E2E5E2] pb-3">
                Editorial & Author Attribution
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Content Type</label>
                  <select
                    value={post.postType || 'Story'}
                    onChange={(e) => {
                      setPost((prev) => ({ ...prev, postType: e.target.value as BlogPostType }));
                      setCloudStatus('unsaved');
                    }}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2.5 text-xs text-[#17201D] outline-none"
                  >
                    <option value="Story">Story / Dispatch</option>
                    <option value="Blog">Technical Blog / Guide</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Article Template</label>
                  <select
                    value={post.template || 'default'}
                    onChange={(e) => {
                      setPost((prev) => ({ ...prev, template: e.target.value as BlogArticleTemplate }));
                      setCloudStatus('unsaved');
                    }}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2.5 text-xs text-[#17201D] outline-none"
                  >
                    <option value="default">Default Highland Editorial (Standard)</option>
                    <option value="field-report">Expedition Field Report</option>
                    <option value="guide">Workshop & Maintenance Guide</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Category</label>
                  <select
                    value={post.category}
                    onChange={(e) => {
                      setPost((prev) => ({ ...prev, category: e.target.value }));
                      setCloudStatus('unsaved');
                    }}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2.5 text-xs text-[#17201D] outline-none"
                  >
                    <option value="Trail Guides">Trail Guides</option>
                    <option value="Club News">Club News</option>
                    <option value="Maintenance">Maintenance</option>
                    <option value="Community">Community</option>
                    <option value="Rider Stories">Rider Stories</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Publication Date Display</label>
                  <input
                    type="text"
                    value={post.publishDate}
                    onChange={(e) => {
                      setPost((prev) => ({ ...prev, publishDate: e.target.value }));
                      setCloudStatus('unsaved');
                    }}
                    placeholder="e.g. Oct 16, 2026"
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-xs text-[#17201D] outline-none"
                  />
                </div>
              </div>

              {/* Author Attribution */}
              <div className="pt-4 border-t border-[#E2E5E2] space-y-4">
                <h4 className="text-xs font-semibold text-[#17201D]">Author Information</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#68736F]">Author Name</label>
                    <input
                      type="text"
                      value={post.authorName}
                      onChange={(e) => {
                        setPost((prev) => ({ ...prev, authorName: e.target.value }));
                        setCloudStatus('unsaved');
                      }}
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs text-[#17201D] outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#68736F]">Author Role / Title</label>
                    <input
                      type="text"
                      value={post.authorRole}
                      onChange={(e) => {
                        setPost((prev) => ({ ...prev, authorRole: e.target.value }));
                        setCloudStatus('unsaved');
                      }}
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs text-[#17201D] outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#68736F]">Author Avatar URL</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={post.authorAvatar || ''}
                        onChange={(e) => {
                          setPost((prev) => ({ ...prev, authorAvatar: e.target.value }));
                          setCloudStatus('unsaved');
                        }}
                        placeholder="https://firebasestorage.googleapis.com/..."
                        className="flex-1 min-w-0 bg-white border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs text-[#17201D] outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setGalleryPickerTarget('avatar')}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Gallery</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Tags Management */}
              <div className="pt-4 border-t border-[#E2E5E2] space-y-3">
                <label className="text-xs font-semibold text-[#17201D] block">Article Tags</label>
                <div className="flex flex-wrap gap-2 mb-2">
                  {(post.tags || []).map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-stone-100 text-xs font-medium text-stone-700"
                    >
                      <span>#{t}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(t)}
                        className="text-stone-400 hover:text-stone-700 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex gap-2 max-w-sm">
                  <input
                    type="text"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddTag())}
                    placeholder="Add tag (e.g. Mau Forest)..."
                    className="flex-1 bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D] outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddTag}
                    className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-semibold text-stone-700 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: SLUG & SEO */}
          {activeStep === 'seo' && (
            <div className="bg-white border border-[#E2E5E2] rounded-2xl p-6 sm:p-8 space-y-6 shadow-xs">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] border-b border-[#E2E5E2] pb-3">
                URL Routing & Search Engine Optimization
              </h3>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#17201D]">Article URL Slug</label>
                    <button
                      type="button"
                      onClick={regenerateSlug}
                      className="text-[11px] font-semibold text-[#087F5B] hover:underline cursor-pointer"
                    >
                      Regenerate from Title
                    </button>
                  </div>
                  <div className="flex items-center bg-stone-50 border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs font-mono">
                    <span className="text-stone-400">/egerton/blog/</span>
                    <input
                      type="text"
                      value={post.slug}
                      onChange={(e) => {
                        setPost((prev) => ({ ...prev, slug: e.target.value }));
                        setCloudStatus('unsaved');
                      }}
                      placeholder="my-article-slug"
                      className="flex-1 bg-transparent text-[#17201D] outline-none font-mono"
                    />
                  </div>
                  <p className="text-[11px] text-[#68736F]">
                    Must be unique, lowercase, and hyphen-separated.
                  </p>
                </div>

                <div className="space-y-1.5 pt-2">
                  <div className="flex justify-between text-xs">
                    <label className="font-semibold text-[#17201D]">SEO Meta Title</label>
                    <span className="text-stone-400">{(post.seoTitle || post.title).length}/60 chars</span>
                  </div>
                  <input
                    type="text"
                    value={post.seoTitle || ''}
                    onChange={(e) => {
                      setPost((prev) => ({ ...prev, seoTitle: e.target.value }));
                      setCloudStatus('unsaved');
                    }}
                    placeholder={post.title || 'Search engine title'}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-xs text-[#17201D] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <label className="font-semibold text-[#17201D]">SEO Meta Description</label>
                    <span className="text-stone-400">{(post.seoDescription || post.excerpt).length}/160 chars</span>
                  </div>
                  <textarea
                    rows={3}
                    value={post.seoDescription || ''}
                    onChange={(e) => {
                      setPost((prev) => ({ ...prev, seoDescription: e.target.value }));
                      setCloudStatus('unsaved');
                    }}
                    placeholder={post.excerpt || 'Brief description for Google search snippets'}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl p-3 text-xs text-[#17201D] outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: LIVE PREVIEW */}
          {activeStep === 'preview' && (
            <div className="space-y-4">
              {/* Device Selector */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-3 flex items-center justify-between shadow-xs">
                <span className="text-xs font-semibold text-stone-700">Preview Device Layout:</span>
                <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`p-1.5 rounded-md cursor-pointer ${
                      previewDevice === 'desktop' ? 'bg-white text-[#087F5B] shadow-xs' : 'text-stone-500'
                    }`}
                    title="Desktop"
                  >
                    <Laptop className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('tablet')}
                    className={`p-1.5 rounded-md cursor-pointer ${
                      previewDevice === 'tablet' ? 'bg-white text-[#087F5B] shadow-xs' : 'text-stone-500'
                    }`}
                    title="Tablet"
                  >
                    <Tablet className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`p-1.5 rounded-md cursor-pointer ${
                      previewDevice === 'mobile' ? 'bg-white text-[#087F5B] shadow-xs' : 'text-stone-500'
                    }`}
                    title="Mobile"
                  >
                    <Smartphone className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Rendered Public Preview Frame */}
              <div
                className={`mx-auto bg-[#FFF8EF] rounded-2xl overflow-hidden shadow-lg border border-[#E5D6C1] transition-all duration-300 ${
                  previewDevice === 'mobile'
                    ? 'max-w-[390px]'
                    : previewDevice === 'tablet'
                    ? 'max-w-[768px]'
                    : 'max-w-4xl'
                }`}
              >
                {/* Simulated Article Header */}
                <div className="p-6 sm:p-10 space-y-4 text-center">
                  <span className="px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[#174D3A]/10 text-[#174D3A] inline-block">
                    {post.category}
                  </span>

                  <h1 className="text-2xl sm:text-4xl font-extrabold text-[#0F3628] leading-tight">
                    {post.title}
                  </h1>

                  {post.excerpt && (
                    <p className="text-sm sm:text-base text-[#4A5568] max-w-2xl mx-auto leading-relaxed">
                      {post.excerpt}
                    </p>
                  )}

                  <div className="flex items-center justify-center gap-3 pt-2 text-xs text-[#68736F]">
                    <span>By <strong className="text-[#17201D]">{post.authorName}</strong></span>
                    <span>•</span>
                    <span>{post.publishDate}</span>
                    <span>•</span>
                    <span>{post.readTime}</span>
                  </div>
                </div>

                {/* Cover Image */}
                <div className="h-64 sm:h-96 w-full overflow-hidden bg-stone-200">
                  <img src={post.coverImage} alt="" className="w-full h-full object-cover" />
                </div>

                {/* Article Body */}
                <div className="p-6 sm:p-12">
                  <div
                    className="prose prose-stone max-w-none text-[#242821] text-base leading-relaxed [&_h1]:text-2xl [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-[#0F3628] [&_p]:mb-4 [&_blockquote]:border-l-4 [&_blockquote]:border-[#F47A20] [&_blockquote]:bg-white [&_blockquote]:p-4 [&_blockquote]:rounded-r-xl [&_blockquote]:italic [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                    dangerouslySetInnerHTML={{ __html: post.content }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── 3. LINK INSERTION MODAL ── */}
      {showLinkModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-stone-200">
            <h3 className="text-sm font-semibold text-[#17201D]">Insert Web Link</h3>
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com"
              className="w-full bg-stone-50 border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-xs text-[#17201D] outline-none"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowLinkModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyInsertLink}
                className="px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold"
              >
                Insert Link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. INLINE IMAGE MODAL ── */}
      {showImageModal && (
        <div className="fixed inset-0 z-60 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-stone-200">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-semibold text-[#17201D]">Insert Article Photograph</h3>
              <button
                type="button"
                onClick={() => setShowImageModal(false)}
                className="text-stone-400 hover:text-stone-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-stone-700 block mb-1">Upload from Computer</label>
                <label className="w-full py-2.5 px-3 rounded-xl border border-dashed border-[#087F5B] bg-[#EAF7F2] text-[#087F5B] font-semibold text-center block cursor-pointer">
                  {uploadingInline ? 'Uploading...' : 'Choose Image File'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleInlineImageFileUpload}
                    disabled={uploadingInline}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="font-semibold text-stone-700 block mb-1">Or Image URL</label>
                <input
                  type="url"
                  value={inlineImageUrl}
                  onChange={(e) => setInlineImageUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full bg-stone-50 border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-stone-700 block mb-1">Caption (optional)</label>
                <input
                  type="text"
                  value={inlineImageCaption}
                  onChange={(e) => setInlineImageCaption(e.target.value)}
                  placeholder="Caption explaining the scene..."
                  className="w-full bg-stone-50 border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-stone-700 block mb-1">Alt Text (optional)</label>
                <input
                  type="text"
                  value={inlineImageAlt}
                  onChange={(e) => setInlineImageAlt(e.target.value)}
                  placeholder="Alt text description..."
                  className="w-full bg-stone-50 border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowImageModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyInsertImage}
                disabled={!inlineImageUrl.trim()}
                className="px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold disabled:opacity-40"
              >
                Insert into Canvas
              </button>
            </div>
          </div>
        </div>
      )}

      <GalleryPickerModal
        isOpen={Boolean(galleryPickerTarget)}
        onClose={() => setGalleryPickerTarget(null)}
        orgId={orgId}
        requireHeroEligible={galleryPickerTarget === 'cover'}
        selectedUrl={
          galleryPickerTarget === 'cover'
            ? post.coverImage
            : galleryPickerTarget === 'avatar'
              ? post.authorAvatar || ''
              : ''
        }
        onSelect={(picked) => {
          if (galleryPickerTarget === 'cover') {
            setPost((prev) => ({
              ...prev,
              coverImage: picked.imageUrl,
              coverImageAlt: prev.coverImageAlt || picked.altText || picked.title || '',
            }));
          } else if (galleryPickerTarget === 'avatar') {
            setPost((prev) => ({ ...prev, authorAvatar: picked.imageUrl }));
          }
          setCloudStatus('unsaved');
          setGalleryPickerTarget(null);
        }}
      />
    </div>
  );
}
