'use client';

import React from 'react';
import { ArrowLeft, Compass, Bike, MapPin } from 'lucide-react';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import { VisualEditableText, VisualEditableButton } from '@/components/cms/VisualEditable';

export default function EgertonNotFound() {
  const { content } = useEgertonPageCms('notFound');

  return (
    <div className="min-h-[75vh] bg-[#FAF6EF] flex items-center justify-center px-4 sm:px-6 py-24">
      <div className="max-w-xl w-full bg-white rounded-3xl border border-[#E5D6C1] shadow-lg p-8 sm:p-12 text-center flex flex-col items-center gap-6">
        <div className="w-16 h-16 rounded-2xl bg-[#0F3628] text-white flex items-center justify-center shadow-md relative">
          <Compass className="w-8 h-8 text-[#F47A20]" />
        </div>

        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F1E6D5] text-[#174D3A] text-xs font-bold uppercase tracking-wider">
            <MapPin className="w-3.5 h-3.5 text-[#F47A20]" />
            <VisualEditableText
              pageKey="notFound"
              path="badge"
              label="404 Badge"
              value={content.badge || 'Trailhead 404'}
              as="span"
            />
          </span>
          <VisualEditableText
            pageKey="notFound"
            path="headline"
            label="404 Headline"
            value={content.headline || 'Off the Mapped Trail'}
            className="font-headline-xl text-[#0F3628] tracking-tight pt-1 block"
            as="h1"
          />
          <VisualEditableText
            pageKey="notFound"
            path="description"
            label="404 Description"
            value={
              content.description ||
              "This story, route, or destination could not be found on the Egerton Campus Cruisers map. Let's get you back onto clear singletrack."
            }
            isMultiline
            className="text-sm sm:text-base text-[#555A50] leading-relaxed block"
            as="p"
          />
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2 w-full">
          <VisualEditableButton
            pageKey="notFound"
            textPath="primaryButtonText"
            urlPath="primaryButtonUrl"
            label="404 Primary Button"
            buttonText={content.primaryButtonText || 'Back to Home'}
            buttonUrl={content.primaryButtonUrl || '/egerton'}
            className="btn-primary-adventure text-xs sm:text-sm inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{content.primaryButtonText || 'Back to Home'}</span>
          </VisualEditableButton>

          <VisualEditableButton
            pageKey="notFound"
            textPath="secondaryButtonText"
            urlPath="secondaryButtonUrl"
            label="404 Secondary Button"
            buttonText={content.secondaryButtonText || 'Rides & Trails'}
            buttonUrl={content.secondaryButtonUrl || '/egerton/rides'}
            className="px-5 py-3 rounded-full bg-[#FAF6EF] hover:bg-[#F1E6D5] text-[#174D3A] border border-[#E5D6C1] text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2"
          >
            <Compass className="w-4 h-4 text-[#F47A20]" />
            <span>{content.secondaryButtonText || 'Rides & Trails'}</span>
          </VisualEditableButton>

          <VisualEditableButton
            pageKey="notFound"
            textPath="portalButtonText"
            urlPath="portalButtonUrl"
            label="404 Portal Button"
            buttonText={content.portalButtonText || 'Explore Bikes'}
            buttonUrl={content.portalButtonUrl || '/portal/egerton'}
            className="px-5 py-3 rounded-full bg-[#174D3A] hover:bg-[#0F3628] text-white text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-2"
          >
            <Bike className="w-4 h-4 text-[#F47A20]" />
            <span>{content.portalButtonText || 'Explore Bikes'}</span>
          </VisualEditableButton>
        </div>
      </div>
    </div>
  );
}
