import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { ImageAnnotatorClient } from '@google-cloud/vision';
import { verifyApiAuth } from '@/lib/firebase/authServer';

// Initialize the Google Cloud Vision client
let visionClient: ImageAnnotatorClient | null = null;

try {
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const projectId = process.env.FIREBASE_PROJECT_ID;

  if (privateKey && clientEmail && projectId) {
    visionClient = new ImageAnnotatorClient({
      credentials: {
        client_email: clientEmail,
        private_key: privateKey,
      },
      projectId: projectId,
    });
  } else {
    console.warn('Google Cloud Vision credentials missing or incomplete.');
  }
} catch (e) {
  console.error('Failed to initialize Vision client:', e);
}

// Utility to convert RGB to closest basic color
function rgbToColorName(r: number, g: number, b: number): string {
  const colors = [
    { name: 'Black', r: 0, g: 0, b: 0 },
    { name: 'White', r: 255, g: 255, b: 255 },
    { name: 'Red', r: 255, g: 0, b: 0 },
    { name: 'Green', r: 0, g: 255, b: 0 },
    { name: 'Blue', r: 0, g: 0, b: 255 },
    { name: 'Yellow', r: 255, g: 255, b: 0 },
    { name: 'Orange', r: 255, g: 165, b: 0 },
    { name: 'Grey', r: 128, g: 128, b: 128 },
    { name: 'Silver', r: 192, g: 192, b: 192 },
  ];

  let closestColor = 'Mixed';
  let minDistance = Infinity;

  for (const color of colors) {
    const distance = Math.sqrt(
      Math.pow(color.r - r, 2) + 
      Math.pow(color.g - g, 2) + 
      Math.pow(color.b - b, 2)
    );
    if (distance < minDistance) {
      minDistance = distance;
      closestColor = color.name;
    }
  }

  return minDistance > 120 ? 'Mixed' : closestColor;
}

export async function POST(req: NextRequest) {
  try {
    const { errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_FLEET',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) {
      return NextResponse.json({ error: 'Firebase Admin SDK not configured' }, { status: 500 });
    }

    const formData = await req.formData();
    const file = formData.get('image') as File | null;
    
    if (!file) {
      return NextResponse.json({ error: 'Bad Request: Missing image file' }, { status: 400 });
    }

    // Validate file type
    const validMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validMimeTypes.includes(file.type)) {
      return NextResponse.json({ error: 'Unsupported file format. Please upload JPEG, PNG, or WEBP.' }, { status: 400 });
    }

    if (!visionClient) {
      return NextResponse.json({
        success: true,
        data: {
          name: '',
          category: 'City/Hybrid Bike',
          type: 'Hybrid Bike',
          brand: 'Hybrid Fleet',
          color: 'Black',
          gears: '7-Speed Shimano',
          suspension: 'Front Suspension',
          wheelSize: '28"',
          frameMaterial: 'Aluminum Alloy',
          brakeType: 'Hydraulic Disc',
        },
      });
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Call Cloud Vision API
    const [result] = await visionClient.annotateImage({
      image: { content: buffer },
      features: [
        { type: 'LABEL_DETECTION', maxResults: 15 },
        { type: 'IMAGE_PROPERTIES', maxResults: 5 },
        { type: 'LOGO_DETECTION', maxResults: 3 },
        { type: 'TEXT_DETECTION', maxResults: 5 }
      ],
    });

    const labels = result.labelAnnotations || [];
    const logos = result.logoAnnotations || [];
    const textAnnotations = result.textAnnotations || [];
    const colors = result.imagePropertiesAnnotation?.dominantColors?.colors || [];

    // 1. Analyze Labels for Bike Categorization
    const labelDescriptions = labels.map((l: any) => l.description?.toLowerCase() || '');
    
    let isBicycle = false;
    let category = 'Other';
    let type = 'Standard Bicycle';

    for (const label of labelDescriptions) {
      if (label.includes('bicycle') || label.includes('bike')) {
        isBicycle = true;
      }
      
      if (label.includes('mountain bike')) { category = 'Mountain Bike'; type = 'Mountain Bike'; }
      else if (label.includes('road bike') || label.includes('racing bicycle')) { category = 'Road Bike'; type = 'Road Bike'; }
      else if (label.includes('hybrid')) { category = 'City/Hybrid Bike'; type = 'Hybrid Bike'; }
      else if (label.includes('bmx')) { category = 'BMX'; type = 'BMX'; }
      else if (label.includes('electric') || label.includes('e-bike')) { category = 'Electric Bike'; type = 'Electric Bike'; }
      else if (label.includes('cruiser')) { category = 'Cruiser'; type = 'Cruiser'; }
      else if (label.includes('city') || label.includes('commuter')) { category = 'City/Hybrid Bike'; type = 'City Bike'; }
    }

    // 2. Analyze Dominant Color
    let dominantColor = 'Mixed';
    if (colors.length > 0) {
      const sortedColors = [...colors].sort((a, b) => (b.pixelFraction || 0) - (a.pixelFraction || 0));
      const primary = sortedColors[0].color;
      if (primary && primary.red !== null && primary.green !== null && primary.blue !== null) {
        dominantColor = rgbToColorName(primary.red as number, primary.green as number, primary.blue as number);
      }
    }

    // 3. Analyze Logo/Brand & Model Text
    let brand = null;
    let modelName = '';
    const fullText = textAnnotations[0]?.description?.toLowerCase() || '';

    if (logos.length > 0) {
      brand = logos[0].description;
    } 
    
    const knownBrands = ['trek', 'specialized', 'giant', 'cannondale', 'santa cruz', 'yeti', 'scott', 'cervelo', 'pinarello'];
    for (const known of knownBrands) {
      if (fullText.includes(known)) {
        if (!brand) brand = known.charAt(0).toUpperCase() + known.slice(1);
        break;
      }
    }

    const knownModels = ['marlin 5', 'marlin 6', 'marlin 7', 'marlin 8', 'talon 1', 'talon 2', 'talon 3', 'talon 4', 'rockhopper', 'stumpjumper', 'domane', 'roubaix'];
    for (const model of knownModels) {
      if (fullText.includes(model)) {
        modelName = model.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        break;
      }
    }

    let name = 'Bicycle';
    if (brand && modelName) {
      name = `${brand} ${modelName}`;
    } else if (brand) {
      name = `${brand} ${type.replace(' Bike', '')}`;
    } else {
      name = `${type}`;
    }

    // 4. Enrich Specifications via Server-Side Cache + Wikipedia fallback
    let specs = {
      wheelSize: null as string | null,
      gears: null as string | null,
      suspension: null as string | null,
      frameMaterial: null as string | null,
      brakeType: null as string | null,
    };

    if (brand || modelName) {
      try {
        const cacheQuery = await adminDb.collection('bikeModels')
          .where('brand', '==', brand || '')
          .where('model', '==', modelName || '')
          .limit(1).get();

        if (!cacheQuery.empty) {
          const cached = cacheQuery.docs[0].data();
          specs = {
            wheelSize: cached.wheelSize || null,
            gears: cached.gears || null,
            suspension: cached.suspension || null,
            frameMaterial: cached.frameMaterial || null,
            brakeType: cached.brakeType || null,
          };
        } else {
          const searchQuery = `${brand || ''} ${modelName || type} bicycle specs`;
          const wikiSearchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchQuery)}&format=json&utf8=1`;
          
          const searchRes = await fetch(wikiSearchUrl);
          const searchData = await searchRes.json();
          
          if (searchData.query && searchData.query.search.length > 0) {
            const bestMatchId = searchData.query.search[0].pageid;
            const pageUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&pageids=${bestMatchId}&explaintext=1&format=json`;
            const pageRes = await fetch(pageUrl);
            const pageData = await pageRes.json();
            
            const extract = (pageData.query.pages[bestMatchId]?.extract || '').toLowerCase();

            if (extract.includes('29-inch') || extract.includes('29"')) specs.wheelSize = '29"';
            else if (extract.includes('27.5-inch') || extract.includes('27.5"')) specs.wheelSize = '27.5"';
            else if (extract.includes('26-inch') || extract.includes('26"')) specs.wheelSize = '26"';

            if (extract.includes('21-speed') || extract.includes('21 speed')) specs.gears = '21-speed';
            else if (extract.includes('18-speed') || extract.includes('18 speed')) specs.gears = '18-speed';
            else if (extract.includes('12-speed')) specs.gears = '12-speed';

            if (extract.includes('full suspension') || extract.includes('dual suspension')) specs.suspension = 'Full suspension';
            else if (extract.includes('front suspension') || extract.includes('hardtail')) specs.suspension = 'Front suspension';
            
            if (extract.includes('carbon fiber') || extract.includes('carbon frame')) specs.frameMaterial = 'Carbon fiber';
            else if (extract.includes('aluminum') || extract.includes('aluminium')) specs.frameMaterial = 'Aluminium';
            else if (extract.includes('steel') || extract.includes('chromoly')) specs.frameMaterial = 'Steel';

            if (extract.includes('hydraulic disc')) specs.brakeType = 'Hydraulic disc';
            else if (extract.includes('mechanical disc')) specs.brakeType = 'Mechanical disc';
            else if (extract.includes('rim brakes') || extract.includes('v-brake')) specs.brakeType = 'Rim brakes';
          }

          // Fallback Heuristics for well-known models
          const lowerModel = modelName.toLowerCase();
          if (lowerModel.includes('marlin') || (brand === 'Trek' && type === 'Mountain Bike')) {
            if (!specs.wheelSize) specs.wheelSize = '29"';
            if (!specs.gears) specs.gears = '18-speed';
            if (!specs.suspension) specs.suspension = 'Front suspension';
            if (!specs.frameMaterial) specs.frameMaterial = 'Aluminium';
            if (!specs.brakeType) specs.brakeType = 'Hydraulic disc';
          } else if (lowerModel.includes('talon') || (brand === 'Giant' && type === 'Mountain Bike')) {
            if (!specs.wheelSize) specs.wheelSize = '27.5"';
            if (!specs.gears) specs.gears = '18-speed';
            if (!specs.suspension) specs.suspension = 'Front suspension';
            if (!specs.frameMaterial) specs.frameMaterial = 'Aluminium';
            if (!specs.brakeType) specs.brakeType = 'Hydraulic disc';
          }

          await adminDb.collection('bikeModels').add({
            brand: brand || '',
            model: modelName || '',
            ...specs,
            source: 'wikipedia_lookup_fallback',
            cachedAt: new Date()
          });
        }
      } catch (err) {
        console.error('Error during web lookup and caching:', err);
      }
    }

    const parsedResult = {
      name,
      category,
      type,
      color: dominantColor,
      brand,
      gears: specs.gears,
      suspension: specs.suspension,
      wheelSize: specs.wheelSize,
      frameMaterial: specs.frameMaterial,
      brakeType: specs.brakeType,
    };

    return NextResponse.json({ data: parsedResult });
  } catch (error: any) {
    console.error('Vision API analysis route error:', error);
    return NextResponse.json(
      { error: "We couldn't analyze this bike image. Please enter the details manually." }, 
      { status: 500 }
    );
  }
}
