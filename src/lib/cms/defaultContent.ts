import {
  EgertonHomePageContent,
  EgertonAboutPageContent,
  EgertonRidesPageContent,
  EgertonEventsPageContent,
  EgertonNavContent,
  EgertonFooterContent,
  EgertonGalleryPageContent,
  EgertonBlogPageContent,
  EgertonSettingsContent,
  GalleryMediaItem,
  BlogPostItem,
  EgertonCmsDocMap,
} from './types';

// ── DEFAULT HOMEPAGE ──────────────────────────────────────────────────────────

export const DEFAULT_HOME_CONTENT: EgertonHomePageContent = {
  heroBadge: 'Egerton University • Njoro Campus',
  heroHeadline: 'Discover Egerton on Two Wheels.',
  heroDescription:
    'Experience campus life and the Great Rift Valley from a fresh perspective. Explore scenic routes, join group rides, and become part of a passionate student cycling community.',
  heroPrimaryCtaText: 'Explore Our Fleet',
  heroPrimaryCtaLink: '/portal/egerton',
  heroSecondaryCtaText: 'View Trails & Routes',
  heroSecondaryCtaLink: '/egerton/rides',
  heroSlides: [
    {
      id: 'slide-1',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
      alt: 'Kenyan university students cycling together on outdoor gravel trail near Egerton University campus in Njoro',
      title: 'Highland Gravel Trails',
      subtitle: 'Mau Forest Border & Escarpment Explorations',
    },
    {
      id: 'slide-2',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCFzcsOV-u20cMPMuvsWLMQAZ_v0nXVmmga2wVhU-FdyM4SscNb0pBHLpg_iRrk4pW1bCMPPraU7xetRsIgKp8arM3u3AG5kfFN6WYqwZ44c0mZIpPw-o7mGAQ_p-yOWixHPtjswLYIz_wWzeOLinYe10wMb_DSspqK2cS5e_gzX-95X7rYPrDTt0qPz5JP2Da2s5IRHyJ0Swh0yu8EyBsrON1TmyAzabYS0fYyQIzwvBfAIh2HgBM',
      alt: 'Student cyclists pausing under leafy acacia trees beside university agricultural research fields in Nakuru',
      title: 'Green Campus Commuting',
      subtitle: 'Fast, Zero-Emission Mobility Across Faculty Halls',
    },
    {
      id: 'slide-3',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuDEaaQmvS1pAWj6RDXhJL9C-bJXNtMSUmygAQ2YRZvle1OZ6rFPXIRxxz6VE9cr7JqoOqd3yznnniWmZWo6oK5eUzFjAz_YUl9Mgoiue2-V_ZcslbqY6asUO2wR9G6HTRBs0sD5pCiIppZW8aCPiMCOF5mHh5pzsvNZyUaLnsAahp00JFsKtPDver0wDshhmRZRMD0wlHxyNeBw4d_eNg2toGuK9fBirfmmePj1_4ZiBCkIiF7rK_A',
      alt: 'Riders rolling down red earth escarpment path overlooking scenic Nakuru valley',
      title: 'Weekend Group Rides',
      subtitle: 'Paced Group Pelotons for Beginners to Endurance Grinders',
    },
    {
      id: 'slide-4',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuB6Al4949WF2CeCRzo8s0ehVgMXeNVD2qm_A2irhCEfU3Hgsb1uEJqvrORbgkd84LXkgSETsMt3B9-modqcohpUYkjXvy6-oC8RoUTFvwK88P4-TEMwhssyUfejTo9R8Rmhy69qfpAnLLkk-qsbiOj9dNNOEMvBZZyvR3edMgql4vhpVVvSHRtfWLwQkuuNFIfGkIHWmwuIYCG1kfJIrmPi4drFOuDe4FsYViQMcI3OsQPu5v3T6s8',
      alt: 'Students smiling on bikes lined up outside historical Lord Egerton Castle avenue',
      title: 'Historical Heritage Routes',
      subtitle: 'Saturday Leisure Cruises to Lord Egerton Castle Grounds',
    },
  ],
  liveStats: {
    stat1Value: '50+',
    stat1Label: 'Smart Fleet Bikes',
    stat2Value: '180+',
    stat2Label: 'Active Student Cruisers',
    stat3Value: '2,250m',
    stat3Label: 'Highland Elevation Base',
  },
  fleetBadge: 'Engineered for Rift Valley Terrain',
  fleetHeading: 'Our Campus & Trail Fleet',
  fleetDescription:
    'From paved lecture sprints to rugged Mau ridge ascents, discover meticulously maintained bikes geared for every riding style.',
  fleetItems: [
    {
      id: 'fleet-mtb',
      name: 'Rift Valley Mountain Grinder',
      type: 'Mountain / Trail',
      hourlyRate: 'KES 60/hr',
      dailyRate: 'KES 300/day',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuDEaaQmvS1pAWj6RDXhJL9C-bJXNtMSUmygAQ2YRZvle1OZ6rFPXIRxxz6VE9cr7JqoOqd3yznnniWmZWo6oK5eUzFjAz_YUl9Mgoiue2-V_ZcslbqY6asUO2wR9G6HTRBs0sD5pCiIppZW8aCPiMCOF5mHh5pzsvNZyUaLnsAahp00JFsKtPDver0wDshhmRZRMD0wlHxyNeBw4d_eNg2toGuK9fBirfmmePj1_4ZiBCkIiF7rK_A',
      features: ['29" Knobby Trail Tyres', 'Front Hydraulic Shock', '1x10 Shimano Deore Gearing', 'Puncture Sealant Tube'],
      description: 'Built for volcanic dirt tracks, Mau Forest climbs, and rugged trails surrounding Njoro.',
      terrainBadge: 'Gravel & Dirt',
    },
    {
      id: 'fleet-commuter',
      name: 'Kilimo Campus Cruiser',
      type: 'City / Commuter',
      hourlyRate: 'KES 40/hr',
      dailyRate: 'KES 200/day',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCFzcsOV-u20cMPMuvsWLMQAZ_v0nXVmmga2wVhU-FdyM4SscNb0pBHLpg_iRrk4pW1bCMPPraU7xetRsIgKp8arM3u3AG5kfFN6WYqwZ44c0mZIpPw-o7mGAQ_p-yOWixHPtjswLYIz_wWzeOLinYe10wMb_DSspqK2cS5e_gzX-95X7rYPrDTt0qPz5JP2Da2s5IRHyJ0Swh0yu8EyBsrON1TmyAzabYS0fYyQIzwvBfAIh2HgBM',
      features: ['Upright Comfort Posture', 'Front Cargo Basket', 'Smooth Pavement Slick Tyres', 'Integrated Dynamo Bell'],
      description: 'Effortless commuting between lecture halls, ARC Hotel, science complex, and student hostels.',
      terrainBadge: 'Tarmac & Paved',
    },
    {
      id: 'fleet-gravel',
      name: 'Mau Escarpment Gravel Pro',
      type: 'Gravel / Adventure',
      hourlyRate: 'KES 80/hr',
      dailyRate: 'KES 400/day',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
      features: ['Flared Drop Handlebars', '40mm Tubeless Tyres', 'Dual Disc Brakes', 'Frame Bag Mounts'],
      description: 'High-speed gravel machine engineered for weekend century rides, Lake Nakuru loops, and long distances.',
      terrainBadge: 'Mixed Endurance',
    },
  ],
  featuredFleet: {
    enabled: true,
    heading: 'Top-Performing Campus & Trail Fleet',
    badge: 'Ranked by Real Cruiser Popularity',
    description:
      'Explore the most-rented, highest-rated cruisers across Kilimo Hall and Gate A stations. Verified by genuine rider mileage and community reviews.',
    selectionStrategy: 'automatic',
    displayCount: 3,
    manualBikeIds: [],
    visibleSpecs: ['gears', 'suspension', 'wheelSize', 'brakeType', 'rate', 'status'],
    cardCtaText: 'Rent This Bike',
    cardCtaTarget: 'details',
    layoutVariant: 'grid',
    imageAspectRatio: 'standard',
  },
  routesBadge: 'Curated GPX Expeditions',
  routesHeading: 'Signature Highlands Routes',
  routesDescription:
    'Meticulously mapped routes ranging from scenic campus loops to exhilarating Rift Valley escarpment descents.',
  routesItems: [
    {
      id: 'route-castle',
      title: 'Lord Egerton Heritage Cruise',
      gradeBadge: 'Grade A • Beginner',
      distance: '18 KM',
      elevation: '+95m Rolling',
      surface: '85% Smooth Tarmac / 15% Lawn Trail',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuB6Al4949WF2CeCRzo8s0ehVgMXeNVD2qm_A2irhCEfU3Hgsb1uEJqvrORbgkd84LXkgSETsMt3B9-modqcohpUYkjXvy6-oC8RoUTFvwK88P4-TEMwhssyUfejTo9R8Rmhy69qfpAnLLkk-qsbiOj9dNNOEMvBZZyvR3edMgql4vhpVVvSHRtfWLwQkuuNFIfGkIHWmwuIYCG1kfJIrmPi4drFOuDe4FsYViQMcI3OsQPu5v3T6s8',
      description:
        'A relaxed historical ride through agricultural research orchards straight to the famous Lord Egerton Castle grounds.',
    },
    {
      id: 'route-mau',
      title: 'Mau Ridge Escarpment Spur',
      gradeBadge: 'Grade B • Intermediate',
      distance: '38 KM',
      elevation: '+480m Climb',
      surface: '65% Gravel / 35% Red Clay',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuDEaaQmvS1pAWj6RDXhJL9C-bJXNtMSUmygAQ2YRZvle1OZ6rFPXIRxxz6VE9cr7JqoOqd3yznnniWmZWo6oK5eUzFjAz_YUl9Mgoiue2-V_ZcslbqY6asUO2wR9G6HTRBs0sD5pCiIppZW8aCPiMCOF5mHh5pzsvNZyUaLnsAahp00JFsKtPDver0wDshhmRZRMD0wlHxyNeBw4d_eNg2toGuK9fBirfmmePj1_4ZiBCkIiF7rK_A',
      description:
        'Winding montane forest borders offering panoramic views over the Great Rift Valley drop. Fast technical gravel descent.',
    },
    {
      id: 'route-caldera',
      title: 'Menengai Caldera Ascent',
      gradeBadge: 'Grade C • Advanced',
      distance: '55 KM',
      elevation: '+890m Extreme',
      surface: '50% Broken Asphalt / 50% Volcanic Rock',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
      description:
        'Full-day challenge tackling switchbacks to the volcanic caldera rim, backed by support sweep vans and certified ride marshals.',
    },
  ],
  ethosBadge: 'Our Philosophy',
  ethosHeading: 'Why We Pedal in Njoro',
  ethosDescription:
    'More than cycling hardware — we cultivate camaraderie, physical endurance, and environmental stewardship across campus.',
  ethosPillars: [
    {
      id: 'ethos-zero-emission',
      icon: 'eco',
      title: 'Zero-Emission Campus',
      description:
        'Replacing motorized transport with clean pedal power across Egerton’s 800-acre agricultural campus.',
    },
    {
      id: 'ethos-no-drop',
      icon: 'favorite',
      title: 'No-Drop Brotherhood',
      description:
        'Every group ride has trained mechanical sweepers and marshals. No rider is ever left behind on a trail.',
    },
    {
      id: 'ethos-autonomy',
      icon: 'build',
      title: 'Mechanical Autonomy',
      description:
        'Weekly open-wrench workshops where every student learns tire patching, brake tuning, and chain lubrication.',
    },
  ],
  galleryBadge: 'Highland Moments',
  galleryHeading: 'Captured Along the Trail',
  galleryDescription:
    'Snapshots from dawn rollouts, muddy escarpment gravel grinds, and sunset returns across the university grounds.',
  galleryItems: [
    {
      id: 'gal-1',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuDEaaQmvS1pAWj6RDXhJL9C-bJXNtMSUmygAQ2YRZvle1OZ6rFPXIRxxz6VE9cr7JqoOqd3yznnniWmZWo6oK5eUzFjAz_YUl9Mgoiue2-V_ZcslbqY6asUO2wR9G6HTRBs0sD5pCiIppZW8aCPiMCOF5mHh5pzsvNZyUaLnsAahp00JFsKtPDver0wDshhmRZRMD0wlHxyNeBw4d_eNg2toGuK9fBirfmmePj1_4ZiBCkIiF7rK_A',
      title: 'Mau Ridge Escarpment Climb',
      category: 'Expedition',
      span: 'md:col-span-2',
    },
    {
      id: 'gal-2',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuB6Al4949WF2CeCRzo8s0ehVgMXeNVD2qm_A2irhCEfU3Hgsb1uEJqvrORbgkd84LXkgSETsMt3B9-modqcohpUYkjXvy6-oC8RoUTFvwK88P4-TEMwhssyUfejTo9R8Rmhy69qfpAnLLkk-qsbiOj9dNNOEMvBZZyvR3edMgql4vhpVVvSHRtfWLwQkuuNFIfGkIHWmwuIYCG1kfJIrmPi4drFOuDe4FsYViQMcI3OsQPu5v3T6s8',
      title: 'Lord Egerton Castle Avenue',
      category: 'Heritage Cruise',
      span: 'md:col-span-1',
    },
    {
      id: 'gal-3',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCFzcsOV-u20cMPMuvsWLMQAZ_v0nXVmmga2wVhU-FdyM4SscNb0pBHLpg_iRrk4pW1bCMPPraU7xetRsIgKp8arM3u3AG5kfFN6WYqwZ44c0mZIpPw-o7mGAQ_p-yOWixHPtjswLYIz_wWzeOLinYe10wMb_DSspqK2cS5e_gzX-95X7rYPrDTt0qPz5JP2Da2s5IRHyJ0Swh0yu8EyBsrON1TmyAzabYS0fYyQIzwvBfAIh2HgBM',
      title: 'Agricultural Fields Pitstop',
      category: 'Campus Commute',
      span: 'md:col-span-1',
    },
    {
      id: 'gal-4',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
      title: 'Dawn Rollout at Student Pavillion',
      category: 'Morning Peloton',
      span: 'md:col-span-2',
    },
  ],
  dispatchHeading: 'Ready to Roll With the Peloton?',
  dispatchQuote:
    'Join over 180 student cyclists exploring Kenya’s Rift Valley. Smart QR unlocks, guided pelotons, and mechanical support await.',
  dispatchCtaText: 'Unlock Your First Ride',
  dispatchCtaLink: '/portal/egerton',

  dispatchCardTitle: 'Active Dispatch',
  dispatchCardBadge: 'Daily Hubs',
  dispatchStationsLabel: 'Stations Active',
  dispatchStationsValue: 'Kilimo Hall Veranda • Gate A Security Hub',
  dispatchHoursLabel: 'Operational Hours',
  dispatchHoursValue: 'Monday – Sunday: 07:00 – 19:30 EAT',
  dispatchSafetyLabel: 'Safety Equipment',
  dispatchSafetyValue: 'Helmets & Smart Keyless Locks included',
  dispatchButtonText: 'View Route Registry',
  dispatchButtonUrl: '/egerton/rides',

  quickFactsTitle: 'Student Club Quick Facts',
  quickFact1Label: 'Membership Fee',
  quickFact1Value: '0 KES (Free)',
  quickFact2Label: 'Standard Rental',
  quickFact2Value: 'From 40 KES/hr',
  quickFact3Label: 'Weekly Long Ride',
  quickFact3Value: 'Saturday 06:30 AM',
  quickFact4Label: 'Station Location',
  quickFact4Value: 'Kilimo Hall Veranda',
};

// ── DEFAULT ABOUT PAGE ────────────────────────────────────────────────────────

export const DEFAULT_ABOUT_CONTENT: EgertonAboutPageContent = {
  heroBadge: 'Chartered Student Outdoor Club • Est. 2018',
  heroHeadline: 'Pedaling Freedom & Community in Njoro.',
  heroSubtitle:
    'Born from dusty agricultural tracks and the fresh highland air of Egerton University, we are on a mission to build a healthier, connected, and environmentally conscious student body.',
  heroBackgroundImage:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuCFzcsOV-u20cMPMuvsWLMQAZ_v0nXVmmga2wVhU-FdyM4SscNb0pBHLpg_iRrk4pW1bCMPPraU7xetRsIgKp8arM3u3AG5kfFN6WYqwZ44c0mZIpPw-o7mGAQ_p-yOWixHPtjswLYIz_wWzeOLinYe10wMb_DSspqK2cS5e_gzX-95X7rYPrDTt0qPz5JP2Da2s5IRHyJ0Swh0yu8EyBsrON1TmyAzabYS0fYyQIzwvBfAIh2HgBM',
  heroStats: {
    stat1: 'Njoro • Mau Escarpment • Lake Nakuru',
    stat2: '180+ Active Student Cruisers',
    stat3: '2,250m Highland Base Altitude',
  },
  originTag: 'Origin Dispatches',
  originHeading: 'Born from dusty farm tracks and the wild air of Njoro.',
  originQuote:
    '“What began with five engineering and agriculture undergrads swapping inner tubes outside Ruwenzori Hall has grown into an enduring expeditionary family across Nakuru county.”',
  originParagraph1:
    'In early 2018, Egerton’s vast agricultural research fields and surrounding pine belts called for something quicker than walking and more grounded than a matatu ride. Equipped with vintage single-speed steel frames, second-hand Japanese mountain bikes, and boundless curiosity, our founders began mapping the unpaved feeder roads linking Njoro town to the foot of the Mau Forest complex.',
  originParagraph2:
    'Today, Egerton Campus Cruisers is chartered as the university’s vanguard outdoor club. We treat the bicycle not as mere hardware, but as an instrument of egalitarian self-discovery, ecological vigilance, and radical friendship that breaks through faculty silos and semester fatigue.',
  originParagraph3:
    'With university administrative support and our modern digital fleet management powered by Swift Pedals, any registered student can check out an adventure-ready bicycle within seconds using their student ID or phone.',
  originImage:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuB6Al4949WF2CeCRzo8s0ehVgMXeNVD2qm_A2irhCEfU3Hgsb1uEJqvrORbgkd84LXkgSETsMt3B9-modqcohpUYkjXvy6-oC8RoUTFvwK88P4-TEMwhssyUfejTo9R8Rmhy69qfpAnLLkk-qsbiOj9dNNOEMvBZZyvR3edMgql4vhpVVvSHRtfWLwQkuuNFIfGkIHWmwuIYCG1kfJIrmPi4drFOuDe4FsYViQMcI3OsQPu5v3T6s8',
  pillarsHeading: 'The Four Club Pillars',
  pillarsDescription: 'The core values that steer every rollout, workshop, and trail expedition.',
  pillars: [
    {
      id: 'pil-community',
      icon: 'groups',
      title: 'Radical Inclusivity',
      description: 'Zero barrier to entry. Complete novices to national-level athletes share the same dirt road.',
    },
    {
      id: 'pil-eco',
      icon: 'eco',
      title: 'Ecological Stewardship',
      description: 'We lead reforestation trail cleanups in the Mau watershed and advocate for green mobility.',
    },
    {
      id: 'pil-autonomy',
      icon: 'build',
      title: 'Mechanical Autonomy',
      description: 'Demystifying bike repairs. Every cruiser learns to change a tube and tension their own brakes.',
    },
    {
      id: 'pil-safety',
      icon: 'health_and_safety',
      title: 'Uncompromised Safety',
      description: 'Mandatory helmets, first-aid marshals on every ride, and sweep vehicles on escarpment routes.',
    },
  ],
  teamHeading: 'Student Leadership Crew',
  teamDescription: 'Meet the passionate cyclists coordinating expeditions, safety clinics, and fleet maintenance.',
  teamMembers: [
    {
      id: 'ldr-brian',
      name: 'Brian Kipkemoi',
      role: 'President',
      course: "BSc. Agricultural Engineering ('25)",
      desc: 'Avid long-distance gravel grinder with over 4,500km of Rift Valley trail scouting. Coordinates club logistics and university liaison relations.',
      focus: 'Endurance & Route Telemetry',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCRoXv7DM2mLtuFG2LuThAcqaMwcI0O2iDID59KsQ9SNOoH9WaeNYPTnl8AvlaTqGa8sxF4sCL0EOEU_CvtfAbPIXyotRKyvfa2uKPEvMn7mfp2s19KiID4rbJGBT9FHBvyQoiPgDtHv1o0BPP1NTgHkSBoH2TmswWMxpsSK47Su9_0Z9xFlj-N-mMj8Jc-gq6Yv4_F_yCKh1ytsMk6huViUYJx_dndD7e_MMZToWsCYSoDJMHFpC0',
      badgeColor: 'bg-primary',
    },
    {
      id: 'ldr-wanjiku',
      name: 'Wanjiku Mwangi',
      role: 'Safety Captain',
      course: "BSc. Environmental Science ('26)",
      desc: 'Certified St. John Ambulance first responder. Oversees ride marshals, roadside triage, and leads the ShePace women’s riding clinic series.',
      focus: 'Ride Safety & Inclusivity',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCbjdrp6Ik8rEG_N9upi-FExG349Ax2P_uqLIcxUbf-RB1R5pCqxFJePRu4Uqu978PQxQOD-bhilbVJXJv97Xn6b5yZq-xNz4OFuVL3JxEE-C-Z1InZMl5zNdNOoRVcH-nGPbcTnOwgKz2YLIJUKG-Why4CD_b5O9nK9-d5RwPBmFiRxeXptLdSSFO1_x9Io6uVIXNu9jU-52mClDxqHmDgo0hSnVmI8cz39o5QT_7F1nfOR4x3Vbs',
      badgeColor: 'bg-secondary',
    },
    {
      id: 'ldr-dennis',
      name: 'Dennis Omondi',
      role: 'Lead Mechanic',
      course: "BSc. Mechanical Engineering ('25)",
      desc: 'The resident drivetrain wizard. Runs weekly tune-up clinics at the Student Center and ensures zero cruisers are sidelined by gear or brake failure.',
      focus: 'Mechanical Autonomy',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCbYLNPcRf-2X4c3PzpY-5lBXs5-6rJIgpMHTLNWl_oqNfTUlDqhgwihysHu5s8wYRpp0cSh5s2OAnzPAfZvQ3Y04fwO69BS3YzwqQavsDRigDCl2WXRqs1RaCBDLLlbuSJzJJ3euegW4govD8YUdTGhlaM6CxDUJZSGXTQvLQ2UnKqGlY0ZtRcKxew0qfUbpvF-PhlYP_RgHk9NljSXTpV4-ROJ5k1PJdWANDfgm4FDWHllKbcZlo',
      badgeColor: 'bg-tertiary',
    },
    {
      id: 'ldr-mercy',
      name: 'Mercy Cherono',
      role: 'Route Scout',
      course: "BSc. Geography & GIS ('26)",
      desc: 'Maps and grades all gravel routes using satellite elevation data. Spearheads community goodwill talks with local chiefs and smallholders along routes.',
      focus: 'Cartography & Relations',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuAGTkP0xhGimduWVxTb1GV4rMzRkTPXt-Wh81kfWD-QBx3WUeA9nRpQLFfHzGS0lYqNGjBeUo56UGcGYdQHOXrWiI6tBE4jO6ibHMdJha2AUKaJBGkWc8DMU_5RPQZAmT4IIgcioUPuvbdU_FfJtoyvfacdCLkJIzJ6aCT6b6x0ZJ7C3ewEsAQDvYT7bSgs4S7_4E-vTKBnsibUINEs5jESFf2YSYGLbcnZ2x2P8yqZHEykmdg8OV4',
      badgeColor: 'bg-[#20231F]',
    },
  ],
  safetyHeading: 'Fleet Standards & Safety Code',
  safetyDescription: 'We operate with strict safety standards to keep every student safe on campus and on the open road.',
  safetyPoints: [
    'Pre-ride 5-point mechanical inspection on all bikes (tires, brakes, chain, headset, quick-releases).',
    'Helmets and high-visibility reflective elements provided with every rental.',
    'St. John Ambulance trained student first-aid marshals ride along on every official club peloton.',
    'Direct coordination with Egerton University Campus Security and local Njoro police for road safety.',
  ],
  safetyDispatchTitle: 'Student Safety Standby Dispatch',
  safetyDispatchText:
    'St. John Ambulance and Egerton University Campus Security numbers are synchronized directly with all registered ride marshals.',
  safetyDeskTitle: 'Incident Escalation Desk',
  safetyDeskPhone: '+254 51 2217781 (Ext. 303)',
  estBadge: 'EST. 2018 / NJORO, KENYA',
  pillarPill1: 'Zero-Emission Commuting',
  pillarPill2: 'Mental Resilience',
  pillarPill3: 'Campus Wellbeing',
  pillarsRefBadge: 'EDN • REF 01',
  originImageCaption: 'WEEKLY CLINIC • NJORO RUWENZORI QUAD',
  originImageBadge: 'FREE TUNE-UPS',
  ctaHeading: 'Ready to Experience Njoro Like Never Before?',
  ctaDescription: 'Whether you need a daily campus commuter or an escarpment trail machine, we have your back.',
  ctaButtonText: 'Reserve a Bike on the Portal',
  ctaButtonLink: '/portal/egerton',
  ctaSecondaryButtonText: 'Explore Routes',
  ctaSecondaryButtonLink: '/egerton/rides',
};

// ── DEFAULT RIDES PAGE ────────────────────────────────────────────────────────

export const DEFAULT_RIDES_CONTENT: EgertonRidesPageContent = {
  heroBadge: 'Njoro Highlands Expedition Log • Vol. 14',
  heroHeadline: 'Trails, Ridges & Horizons.',
  heroDescription:
    'From gentle tarmac campus loops to thrilling gravel descents in Nakuru County — discover the untamed adventures waiting for your wheels.',
  heroBackgroundImage:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
  statusBadge: 'Dry Trails • Optimal Pacing',
  fieldStatusLabel: 'Live Field Status',
  weekendRidersCount: '42 Riders Registered',
  riftAltitude: '2,230m Highland Base',
  cultureHeading: 'Riding Culture & Graded Topography',
  cultureDescription:
    'Every peloton operates with calibrated pacing, sweepers, and safety marshals designed for varying student endurance levels.',
  rides: [
    {
      id: 'mau',
      gradeKey: 'grade-b',
      gradeBadge: 'Grade B • Intermediate',
      gradeBadgeBg: 'bg-[#20231F]',
      gradeBadgeText: 'text-primary-container',
      distance: '38 KM',
      elevation: '+480m Climb',
      location: 'Mau Escarpment Spur • Packed Clay & Murram',
      title: 'The Mau Ridge Escarpment Expedition',
      description:
        'Winding climbs through indigenous montane forest borders offering panoramic visual vistas over the Great Rift Valley drop. Fast technical gravel descent back to campus.',
      surfaceSummary: '65% Gravel / 35% Red Dirt',
      surfacePcts: [
        { label: 'Gravel', pct: 65, colorClass: 'bg-secondary' },
        { label: 'Red Dirt', pct: 35, colorClass: 'bg-primary-container' },
      ],
      kit: ['Mountain Bike', 'Helmet', '2L Hydration', 'Spare Tube'],
      schedule: 'Saturday • 06:30 Rollout',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuDEaaQmvS1pAWj6RDXhJL9C-bJXNtMSUmygAQ2YRZvle1OZ6rFPXIRxxz6VE9cr7JqoOqd3yznnniWmZWo6oK5eUzFjAz_YUl9Mgoiue2-V_ZcslbqY6asUO2wR9G6HTRBs0sD5pCiIppZW8aCPiMCOF5mHh5pzsvNZyUaLnsAahp00JFsKtPDver0wDshhmRZRMD0wlHxyNeBw4d_eNg2toGuK9fBirfmmePj1_4ZiBCkIiF7rK_A',
      alt: 'Group of student cyclists traversing a lush red-earth dirt ridge road flanked by green indigenous Mau Forest trees in Nakuru.',
      logistics: [
        'Rollout: 06:30 AM from Pavilion Car Park',
        'Mechanical Van: Present for sweep and gear carriage',
        'Mandatory: Helmet, 2x bidons (min 1.5L), spare 29/27.5 inner tube',
        'Return: Estimated 11:30 AM before afternoon temperature peak',
      ],
    },
    {
      id: 'heritage',
      gradeKey: 'grade-a',
      gradeBadge: 'Grade A • Beginner Friendly',
      gradeBadgeBg: 'bg-secondary-container',
      gradeBadgeText: 'text-on-secondary-fixed-variant',
      distance: '18 KM',
      elevation: '+95m Rolling',
      location: 'Egerton Main Gate to Castle Parkland • Smooth Tarmac',
      title: 'Lord Egerton Heritage Cruise',
      description:
        'Leisurely historical pedal traversing agricultural university orchards to the fortress-like Lord Egerton Castle grounds. Features outdoor picnic breaks and architectural photo checkpoints.',
      surfaceSummary: '85% Smooth Pavement / 15% Lawn Trail',
      surfacePcts: [
        { label: 'Pavement', pct: 85, colorClass: 'bg-secondary' },
        { label: 'Lawn Trail', pct: 15, colorClass: 'bg-tertiary-container' },
      ],
      kit: ['Any Bicycle', 'Helmet', 'Student ID', 'Snack Pack'],
      schedule: 'Sunday • 09:00 Rollout',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuB6Al4949WF2CeCRzo8s0ehVgMXeNVD2qm_A2irhCEfU3Hgsb1uEJqvrORbgkd84LXkgSETsMt3B9-modqcohpUYkjXvy6-oC8RoUTFvwK88P4-TEMwhssyUfejTo9R8Rmhy69qfpAnLLkk-qsbiOj9dNNOEMvBZZyvR3edMgql4vhpVVvSHRtfWLwQkuuNFIfGkIHWmwuIYCG1kfJIrmPi4drFOuDe4FsYViQMcI3OsQPu5v3T6s8',
      alt: 'Young Kenyan university students riding upright commuter and retro bikes along an ancient cypress-lined avenue leading toward Lord Egerton Castle in Njoro.',
      logistics: [
        'Rollout: 09:00 AM from Main Gate Student Arch',
        'Pace: Relaxed conversation tempo (14-16 km/h)',
        'Pitstop: Castle gardens picnic lawns & fresh milk station',
        'Return: 12:30 PM with group photos at university fountain',
      ],
    },
    {
      id: 'menengai',
      gradeKey: 'grade-c',
      gradeBadge: 'Grade C • Endurance',
      gradeBadgeBg: 'bg-[#20231F]',
      gradeBadgeText: 'text-primary-container',
      distance: '55 KM',
      elevation: '+890m Extreme',
      location: 'Nakuru City Outskirts to Caldera Rim • Volcanic Rock',
      title: 'Menengai Caldera Outing',
      description:
        'Full-day highland challenge tackling volcanic switchbacks up to the caldera rim. Features official student escort marshals, hydration support van, and technical downhill return.',
      surfaceSummary: '50% Broken Asphalt / 50% Jagged Volcanic Trail',
      surfacePcts: [
        { label: 'Asphalt', pct: 50, colorClass: 'bg-secondary' },
        { label: 'Volcanic Rock', pct: 50, colorClass: 'bg-primary-container' },
      ],
      kit: ['Trail Mountain Bike', 'Full Protective Gear', 'Hydration Pack', 'Tubeless Kit'],
      schedule: '1st Saturday of Month • 05:45 Rollout',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
      alt: 'Rugged highland landscape showing volcanic ridge rocks with student mountain biker cresting a steep trail overlooking the Great Rift Valley.',
      logistics: [
        'Rollout: 05:45 AM from Kilimo Hall',
        'Support: Dedicated chase pickup with bike rack & electrolyte drums',
        'Prerequisite: Prior completion of Grade B ride or approval from Safety Captain',
        'Return: 16:00 PM with debrief at Nakuru town cycling stop',
      ],
    },
  ],
  dispatchHeading: 'Have a Trail You Want Mapped?',
  dispatchDescription:
    'Our Route Scouting committee regularly explores new paths across Nakuru, Rongai, and the Mau Forest borders. Submit your coordinates or join our scouting crew.',
  dispatchCtaText: 'Propose a Route to Scouts',
  dispatchCtaLink: '/egerton/events#pitch',
};

// ── DEFAULT EVENTS PAGE ───────────────────────────────────────────────────────

export const DEFAULT_EVENTS_CONTENT: EgertonEventsPageContent = {
  heroBadge: 'Rift Valley Pelotons & Meetups • 2026 Season',
  heroHeadline: 'Activities, Rides & Gatherings.',
  heroDescription:
    'From weekly social twilight spins across university pastures to full-day escarpment expeditions — explore what is on the club calendar and RSVP your wheels.',
  heroBackgroundImage:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
  nextRideStatus: 'Next Ride In: 2 Days',
  nextRideDate: 'Saturday • 06:30 AM',
  registeredCount: '34 Cruisers Confirmed',
  marqueeBadge: 'Flagship Annual Gathering',
  marqueeTitle: 'The 3rd Annual Campus Cyclo-Festival',
  marqueeDate: 'Saturday, Nov 14, 2026',
  marqueeLocation: 'Egerton University Sports Pavilion Grounds',
  marqueeDistance: '35 KM / 15 KM Categories',
  marqueeElevation: '+420m Climb',
  marqueeDescription:
    'Our biggest campus cycling celebration of the academic year. Featuring multi-faculty sprint relays, a novice friendly historical castle cruise, slow-bike balancing contests, live DJ sets, outdoor barbecue, and free mechanical tune-ups for all student bikes.',
  marqueeImage:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuDEaaQmvS1pAWj6RDXhJL9C-bJXNtMSUmygAQ2YRZvle1OZ6rFPXIRxxz6VE9cr7JqoOqd3yznnniWmZWo6oK5eUzFjAz_YUl9Mgoiue2-V_ZcslbqY6asUO2wR9G6HTRBs0sD5pCiIppZW8aCPiMCOF5mHh5pzsvNZyUaLnsAahp00JFsKtPDver0wDshhmRZRMD0wlHxyNeBw4d_eNg2toGuK9fBirfmmePj1_4ZiBCkIiF7rK_A',
  marqueeActivities: [
    '35 KM Mau Foothills Challenge',
    '15 KM Heritage Leisure Cruise',
    'Slow-Bike Balance Championship',
    'Open-Air BBQ & Drivetrain Tune-up Clinic',
  ],
  eventsListHeading: 'Upcoming Expeditions & Clinics',
  eventsListDescription: 'Browse scheduled club rides, workshops, and community events.',
  events: [
    {
      id: 'evt-sunset-clinic',
      title: 'Drivetrain & Puncture Repair Clinic',
      category: 'Workshops',
      date: 'Thursday, Oct 22, 2026',
      time: '16:30 - 18:00 EAT',
      distance: 'Hands-on Clinic',
      difficulty: 'All Welcome',
      pace: 'Stationary Workshop',
      description:
        'Hands-on practical session led by Lead Mechanic Dennis. Learn tubeless tire plugging, quick-link chain repair, indexing your derailleur, and emergency roadside triage.',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCbYLNPcRf-2X4c3PzpY-5lBXs5-6rJIgpMHTLNWl_oqNfTUlDqhgwihysHu5s8wYRpp0cSh5s2OAnzPAfZvQ3Y04fwO69BS3YzwqQavsDRigDCl2WXRqs1RaCBDLLlbuSJzJJ3euegW4govD8YUdTGhlaM6CxDUJZSGXTQvLQ2UnKqGlY0ZtRcKxew0qfUbpvF-PhlYP_RgHk9NljSXTpV4-ROJ5k1PJdWANDfgm4FDWHllKbcZlo',
      logistics: 'Engineering Quad Workshop B • Tools and spare practice tubes provided free',
      spotsLeft: 25,
      badgeBg: 'bg-[#286B4B]/20 border border-[#286B4B]/30',
      badgeText: 'text-[#286B4B]',
    },
    {
      id: 'evt-mau-ascent',
      title: 'Mau Foothills Forest Gravel Ride',
      category: 'Group Rides',
      date: 'Saturday, Oct 24, 2026',
      time: '06:30 - 11:30 EAT',
      distance: '38 KM',
      elevation: '+480m',
      difficulty: 'Intermediate (Grade B)',
      pace: '18-22 km/h Moderate',
      description:
        'Rolling climb through indigenous montane forest feeder roads up to the escarpment lookout. Features sweeping valley vistas and an exhilarating gravel descent back to Njoro.',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
      logistics: 'Rollout from Pavilion Car Park • Support van present with electrolyte hydration & spare tubes',
      spotsLeft: 18,
      badgeBg: 'bg-[#F47A20]/20 border border-[#F47A20]/30',
      badgeText: 'text-[#F47A20]',
    },
    {
      id: 'evt-she-pace',
      title: 'ShePace: Women’s Sunset Campus Ride',
      category: 'Social & Outreach',
      date: 'Sunday, Oct 25, 2026',
      time: '16:00 - 18:00 EAT',
      distance: '14 KM',
      elevation: '+45m',
      difficulty: 'Beginner Friendly',
      pace: '14-16 km/h Conversational',
      description:
        'An empowering, welcoming group pedal designed for female cruisers. Led by Safety Captain Wanjiku Mwangi, covering relaxed campus perimeter lanes followed by sunset milk shakes.',
      image:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCbjdrp6Ik8rEG_N9upi-FExG349Ax2P_uqLIcxUbf-RB1R5pCqxFJePRu4Uqu978PQxQOD-bhilbVJXJv97Xn6b5yZq-xNz4OFuVL3JxEE-C-Z1InZMl5zNdNOoRVcH-nGPbcTnOwgKz2YLIJUKG-Why4CD_b5O9nK9-d5RwPBmFiRxeXptLdSSFO1_x9Io6uVIXNu9jU-52mClDxqHmDgo0hSnVmI8cz39o5QT_7F1nfOR4x3Vbs',
      logistics: 'Meet outside Ruwenzori Hall • Club loaner bikes available for novices without wheels',
      spotsLeft: 22,
      badgeBg: 'bg-[#7BAE72]/20 border border-[#7BAE72]/30',
      badgeText: 'text-[#174D3A]',
    },
  ],
  weeklyCadenceHeading: 'Weekly Club Cadence',
  weeklyCadenceDescription: 'Our regular recurring rhythms throughout the semester.',
  weeklyCadence: [
    {
      id: 'cad-tue',
      day: 'Tuesday',
      title: 'Track Sprints & Conditioning',
      time: '06:00 - 07:15 AM',
      location: 'University Athletics Oval Track',
      pace: 'High Intensity Intervals',
      description: 'Interval sprints, cadence drills, and core stability before morning 8 AM lectures.',
      icon: 'timer',
    },
    {
      id: 'cad-thu',
      day: 'Thursday',
      title: 'Sunset Open Wrench Clinic',
      time: '16:30 - 18:00 PM',
      location: 'Kilimo Hall Student Quad',
      pace: 'Hands-on Mechanical',
      description: 'Community repair bench. Tune your gears, true wheels, and lube chains with club tools.',
      icon: 'build',
    },
    {
      id: 'cad-sat',
      day: 'Saturday',
      title: 'Long Highland Trail Expedition',
      time: '06:30 AM - 12:00 PM',
      location: 'Pavilion Car Park (Rollout)',
      pace: 'Graded Peloton (A/B/C)',
      description: 'The premier weekly adventure. Mau Forest trails, escarpment overlooks, and village dirt routes.',
      icon: 'explore',
    },
    {
      id: 'cad-sun',
      day: 'Sunday',
      title: 'Recovery Leisure Cruise',
      time: '09:00 - 11:30 AM',
      location: 'Main Gate Student Arch',
      pace: 'Gentle (14-16 km/h)',
      description: 'Slow-pedal historical ride to Lord Egerton Castle or campus orchards with picnic stops.',
      icon: 'local_cafe',
    },
  ],
  highlightsHeading: 'Impact & Trail Highlights',
  treesPlantedMetric: '450+ Mau Forest Seedlings Planted',
  ladiesClinicMetric: '120+ First-time Women Cyclists Trained',
  pitchRideHeading: 'Have an Idea for a Trail or Meetup?',
  pitchRideDescription:
    'Are you a student club, hostel wing, or faculty team wanting a custom group ride? Talk to our ride directors and we will help organize routes, bikes, and marshals.',
  pitchRideButtonText: 'Pitch a Ride to Marshals',
};

// ── DEFAULT NAVIGATION ────────────────────────────────────────────────────────

export const DEFAULT_NAV_CONTENT: EgertonNavContent = {
  brandTitle: 'Egerton Campus Cruisers',
  brandSubtitle: 'Njoro Highlands Cycling Club',
  links: [
    { label: 'Home', href: '/egerton' },
    { label: 'About', href: '/egerton/about' },
    { label: 'Rides & Trails', href: '/egerton/rides' },
    { label: 'Activities & Events', href: '/egerton/events' },
    { label: 'Gallery', href: '/egerton/gallery' },
    { label: 'Stories & Blog', href: '/egerton/blog' },
  ],
  primaryCtaText: 'Explore Bikes',
  primaryCtaLink: '/portal/egerton',
};

// ── DEFAULT FOOTER ────────────────────────────────────────────────────────────

export const DEFAULT_FOOTER_CONTENT: EgertonFooterContent = {
  brandQuote:
    'Dedicated to sustainable student mobility, highland trail adventures, and fostering an active cycling culture across Egerton University and the Great Rift Valley.',
  topBannerBadge: 'Next Group Expedition:',
  topBannerNotice: 'Saturday 06:30 AM at Gate A Archways • Escort Marshals & Sweep Support Provided',
  topBannerButtonText: 'Book Loaner Bike',
  topBannerButtonLink: '/portal/egerton',
  locationAddress: 'Njoro Main Campus, Nakuru County, Kenya',
  locationCoordinates: '(0.3689° S, 35.9324° E • Elevation 2,238m ASL)',
  stationHours: 'Station Hours: Daily 07:00 – 19:30 EAT',
  dispatchTitle: 'Highland Trail Dispatch',
  dispatchDescription:
    'Subscribe for weekend group ride GPX tracks, tire maintenance tips, and special festival announcements.',
  dispatchButtonText: 'Student Sign Up & Rentals',
  dispatchButtonLink: '/portal/egerton',
  emergencyContactCampus: '+254 51 2217781 (Ext. 303)',
  emergencyContactMedical: '+254 711 000 999 (St. John Standby)',
  whatsappHotline: '+254 700 123 456',
  columns: [
    {
      title: 'Club & Community',
      links: [
        { label: 'About the Club', href: '/egerton/about' },
        { label: 'Leadership & Marshals', href: '/egerton/about#team' },
        { label: 'Photo Chronicles', href: '/egerton/gallery' },
        { label: 'Stories & News', href: '/egerton/blog' },
        { label: 'Student Membership', href: '/egerton/about#membership' },
      ],
    },
    {
      title: 'Trails & Fleet',
      links: [
        { label: 'Rift Valley Routes', href: '/egerton/rides' },
        { label: 'Graded Topography', href: '/egerton/rides#culture' },
        { label: 'Bike Fleet & Rates', href: '/egerton#fleet' },
        { label: 'Student Rental Portal', href: '/portal/egerton' },
      ],
    },
    {
      title: 'Activities & Events',
      links: [
        { label: 'Calendar & Meetups', href: '/egerton/events' },
        { label: 'Campus Cyclo-Festival', href: '/egerton/events#festival' },
        { label: 'Weekly Club Cadence', href: '/egerton/events#cadence' },
        { label: 'Propose a Route', href: '/egerton/events#pitch' },
      ],
    },
  ],
  copyrightText: '© 2026 Egerton Campus Cruisers. All rights reserved. Powered by Swift Pedals.',
};

// ── DEFAULT GALLERY CONTENT ───────────────────────────────────────────────────

export const DEFAULT_GALLERY_CONTENT: EgertonGalleryPageContent = {
  heroBadge: 'Visual Chronicles • Njoro Highlands',
  heroHeadline: 'Moments Captured Across Rift Valley Trails.',
  heroDescription:
    'A high-definition visual chronicle of student pelotons, escarpment sunrise rides, mechanical masterclasses, and vibrant campus life at Egerton University.',
  heroCoverImage:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
  categories: ['All', 'Expeditions', 'Campus Life', 'Heritage', 'Events', 'Workshops', 'Portraits'],
  items: [
    {
      id: 'gal-1',
      title: 'Mau Escarpment Rim Run',
      caption: 'A 14-rider peloton ascending the red volcanic trails near the border of the Mau Forest complex at dawn.',
      category: 'Expeditions',
      imageUrl:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
      photographer: 'Brian Kipruto',
      location: 'Mau Narok Border Ridge',
      aspectRatio: 'landscape',
      featured: true,
      isPublished: true,
      order: 1,
      createdAt: '2026-03-20T08:00:00Z',
    },
    {
      id: 'gal-2',
      title: 'Friday Twilight Campus Roll',
      caption: 'Students coasting past the Administration Block under the golden canopy of acacia trees.',
      category: 'Campus Life',
      imageUrl:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCFzcsOV-u20cMPMuvsWLMQAZ_v0nXVmmga2wVhU-FdyM4SscNb0pBHLpg_iRrk4pW1bCMPPraU7xetRsIgKp8arM3u3AG5kfFN6WYqwZ44c0mZIpPw-o7mGAQ_p-yOWixHPtjswLYIz_wWzeOLinYe10wMb_DSspqK2cS5e_gzX-95X7rYPrDTt0qPz5JP2Da2s5IRHyJ0Swh0yu8EyBsrON1TmyAzabYS0fYyQIzwvBfAIh2HgBM',
      photographer: 'Wanjiku Kamau',
      location: 'Pavilion to Graduation Square',
      aspectRatio: 'square',
      featured: true,
      isPublished: true,
      order: 2,
      createdAt: '2026-03-22T17:30:00Z',
    },
    {
      id: 'gal-3',
      title: 'Lord Egerton Gate Arrival',
      caption: 'The weekend leisure group stopping at the majestic wrought iron gates of Lord Egerton Castle.',
      category: 'Heritage',
      imageUrl:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuB6Al4949WF2CeCRzo8s0ehVgMXeNVD2qm_A2irhCEfU3Hgsb1uEJqvrORbgkd84LXkgSETsMt3B9-modqcohpUYkjXvy6-oC8RoUTFvwK88P4-TEMwhssyUfejTo9R8Rmhy69qfpAnLLkk-qsbiOj9dNNOEMvBZZyvR3edMgql4vhpVVvSHRtfWLwQkuuNFIfGkIHWmwuIYCG1kfJIrmPi4drFOuDe4FsYViQMcI3OsQPu5v3T6s8',
      photographer: 'Brian Kipruto',
      location: 'Lord Egerton Castle Main Avenue',
      aspectRatio: 'portrait',
      featured: false,
      isPublished: true,
      order: 3,
      createdAt: '2026-03-24T10:15:00Z',
    },
    {
      id: 'gal-4',
      title: 'Annual Cyclo-Festival Peloton',
      caption: 'Over 60 student and alumni riders streaming down the university entrance boulevard during Cyclo-Fest 2025.',
      category: 'Events',
      imageUrl:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuDEaaQmvS1pAWj6RDXhJL9C-bJXNtMSUmygAQ2YRZvle1OZ6rFPXIRxxz6VE9cr7JqoOqd3yznnniWmZWo6oK5eUzFjAz_YUl9Mgoiue2-V_ZcslbqY6asUO2wR9G6HTRBs0sD5pCiIppZW8aCPiMCOF5mHh5pzsvNZyUaLnsAahp00JFsKtPDver0wDshhmRZRMD0wlHxyNeBw4d_eNg2toGuK9fBirfmmePj1_4ZiBCkIiF7rK_A',
      photographer: 'Kelvin Mwangi',
      location: 'Njoro Gate Loop',
      aspectRatio: 'landscape',
      featured: true,
      isPublished: true,
      order: 4,
      createdAt: '2026-03-25T11:00:00Z',
    },
    {
      id: 'gal-5',
      title: 'Hydraulic Disc Brake Clinic',
      caption: 'Hands-on mechanical clinic teaching student riders how to bleed Shimano mineral oil brakes safely.',
      category: 'Workshops',
      imageUrl:
        'https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=1000&q=80',
      photographer: 'Mercy Achieng',
      location: 'Cruisers Workshop Hub',
      aspectRatio: 'portrait',
      featured: false,
      isPublished: true,
      order: 5,
      createdAt: '2026-03-26T14:20:00Z',
    },
    {
      id: 'gal-6',
      title: 'Lead Marshal Ready at Sunrise',
      caption: 'Lead marshal Kevin in high-visibility kit performing tyre pressure checks before the 50km endurance run.',
      category: 'Portraits',
      imageUrl:
        'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=1000&q=80',
      photographer: 'Kelvin Mwangi',
      location: 'Kilimo Hall Forecourt',
      aspectRatio: 'square',
      featured: false,
      isPublished: true,
      order: 6,
      createdAt: '2026-03-27T06:30:00Z',
    },
    {
      id: 'gal-7',
      title: 'Tatton Farm Agro-Trail Crossing',
      caption: 'Cruising through the rolling maize and dairy fields of Tatton Agricultural Park on gravel hybrids.',
      category: 'Expeditions',
      imageUrl:
        'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?auto=format&fit=crop&w=1200&q=80',
      photographer: 'Brian Kipruto',
      location: 'Tatton Farm Pastures',
      aspectRatio: 'wide',
      featured: true,
      isPublished: true,
      order: 7,
      createdAt: '2026-03-28T09:45:00Z',
    },
    {
      id: 'gal-8',
      title: 'Hostel Quad Morning Commute',
      caption: 'Fast, clean, zero-emission student transport from Ruwhi Hall to the Faculty of Science lecture theatres.',
      category: 'Campus Life',
      imageUrl:
        'https://images.unsplash.com/photo-1517649763962-0c623266ddc0?auto=format&fit=crop&w=1000&q=80',
      photographer: 'Wanjiku Kamau',
      location: 'Ruwhi Hostel Avenue',
      aspectRatio: 'portrait',
      featured: false,
      isPublished: true,
      order: 8,
      createdAt: '2026-03-29T07:50:00Z',
    },
    {
      id: 'gal-9',
      title: 'Sunset Over Rift Valley Horizon',
      caption: 'Golden hour silhouette of riders catching their breath after the punishing climb up the Njoro viewpoint.',
      category: 'Expeditions',
      imageUrl:
        'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1200&q=80',
      photographer: 'Brian Kipruto',
      location: 'Menengai Crest Viewpoint',
      aspectRatio: 'landscape',
      featured: true,
      isPublished: true,
      order: 9,
      createdAt: '2026-03-30T18:15:00Z',
    },
    {
      id: 'gal-10',
      title: 'Tubeless Tyre Sealing Masterclass',
      caption: 'Demonstrating sealant injection and bead seating techniques for thorn-resistant Rift Valley riding.',
      category: 'Workshops',
      imageUrl:
        'https://images.unsplash.com/photo-1511994298241-608e28f14fde?auto=format&fit=crop&w=1000&q=80',
      photographer: 'Mercy Achieng',
      location: 'Cruisers Workshop Hub',
      aspectRatio: 'square',
      featured: false,
      isPublished: true,
      order: 10,
      createdAt: '2026-04-01T15:00:00Z',
    },
    {
      id: 'gal-11',
      title: 'Castle Grounds Leisure Picnic',
      caption: 'Unwinding with fresh passion fruit juice and packed lunches after a brisk 18km spin to the castle.',
      category: 'Heritage',
      imageUrl:
        'https://images.unsplash.com/photo-1528605248644-14dd04022da1?auto=format&fit=crop&w=1200&q=80',
      photographer: 'Kelvin Mwangi',
      location: 'Lord Egerton Castle Lawns',
      aspectRatio: 'landscape',
      featured: false,
      isPublished: true,
      order: 11,
      createdAt: '2026-04-02T13:30:00Z',
    },
    {
      id: 'gal-12',
      title: 'Freshers Orientation Ride Kickoff',
      caption: 'Welcoming new first-year students to the club with slow rolls, safety helmets, and mentor pairings.',
      category: 'Events',
      imageUrl:
        'https://images.unsplash.com/photo-1471506480208-91b3a4cc78be?auto=format&fit=crop&w=1200&q=80',
      photographer: 'Brian Kipruto',
      location: 'Student Union Pavilion',
      aspectRatio: 'landscape',
      featured: false,
      isPublished: true,
      order: 12,
      createdAt: '2026-04-03T16:00:00Z',
    },
  ],
};

// ── DEFAULT BLOG CONTENT ──────────────────────────────────────────────────────

export const DEFAULT_BLOG_CONTENT: EgertonBlogPageContent = {
  heroBadge: 'The Cruiser Dispatch & Stories',
  heroHeadline: 'Highland Chronicles, Trail Wisdom & Club Dispatches.',
  heroDescription:
    'In-depth route guides, mechanical maintenance tutorials, athlete profiles, and the latest news from the Egerton cycling community in Nakuru County.',
  categories: ['All', 'Trail Guides', 'Club News', 'Maintenance', 'Community', 'Rider Stories'],
  posts: [
    {
      id: 'post-1',
      slug: 'navigating-mau-forest-edge-the-ultimate-njoro-gravel-loop',
      title: 'Navigating the Mau Forest Edge: The Ultimate Njoro Gravel Loop',
      subtitle: 'A complete 42km reconnaissance guide covering gradient profiles, tyre pressure recommendations, and local refueling stops.',
      excerpt:
        'Perched at 2,200m above sea level, the Njoro-Mau transition offers some of East Africa’s most exhilarating volcanic gravel riding. Here is our field-tested expedition guide.',
      coverImage:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
      coverImageAlt: 'Kenyan cyclists riding along scenic Mau Forest escarpment trail',
      category: 'Trail Guides',
      authorName: 'Brian Kipruto',
      authorRole: 'Lead Route Scout & Club Secretary',
      authorAvatar:
        'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
      publishDate: 'March 28, 2026',
      readTime: '6 min read',
      isFeatured: true,
      status: 'published',
      tags: ['Gravel', 'Mau Forest', 'Trail Guide', 'Rift Valley'],
      content: `## The Majesty of the High Escarpment

Riding out of the Njoro gate at 6:45 AM, the air is crisp, biting, and scented with eucalyptus. For anyone who has only ridden tarmac circuits around Nakuru Town, turning south toward the Mau Forest rim is a revelation in terrain.

The elevation climbs relentlessly from 2,150 meters to nearly 2,420 meters over a punchy 14-kilometer stretch. You are greeted not by monotonous asphalt, but by rich reddish loam packed firm by farm tractors and early morning herd movements.

> "The Mau Ridge run isn't just about raw power; it is an exercise in rhythmic cadence, line choice, and pacing your oxygen consumption in the thin highland air."
> — Brian Kipruto, Head Scout

---

### Route Key Statistics

- **Total Distance:** 42.4 kilometers
- **Total Elevation Gain:** 680 meters
- **Terrain Breakdown:** 65% unpaved gravel & hardpack loam, 25% double-track farm lanes, 10% tarmac transition
- **Recommended Tyre Width:** 38c to 45c (tubeless strongly advised)
- **Ideal Tyre Pressure:** 32–36 PSI for a 70kg rider

---

### Segment 1: Njoro Gate to Tatton Farm Crossing (KM 0 – 12)

The first dozen kilometers serve as the warm-up. You cruise past student residence blocks before dropping gently into the agricultural basin of Tatton Farm. Here, wide double tracks allow riders to converse two abreast. Keep your eyes open for cattle gates and morning tractor traffic.

Watch your gearing as you cross the stone culvert at Kilometer 9. A steep 11% pinch immediately tests cold quadriceps. Shift early into your granny ring and keep your cadence smooth.

---

### Segment 2: The Red Loam Wall (KM 12 – 28)

This is the defining sector of the Mau Loop. The gradient steepens and the surface transitions to red volcanic gravel interspersed with loose volcanic shale. 

**Pro Tips for this Sector:**
1. **Stay Seated:** Standing on 12% gravel inclines will cause your rear tyre to spin out. Keep your weight centered over the rear axle.
2. **Hydrate Early:** The high altitude dry air will dehydrate you before you even notice sweat pooling. Take deliberate sips every 15 minutes.
3. **Beware Acacia Thorns:** The hedgerows bordering the local smallholder farms carry notorious three-inch thorns. Tubeless sealant or slime-filled tubes are mandatory.

---

### Refueling at Chemasis Trading Center

At Kilometer 31, the trail pops out onto the perimeter road of Chemasis. Stop at *Mama Joy’s Duka* for freshly boiled sweet potatoes, ripe bananas, and ice-cold *maziwa lala*. The locals love seeing the cruiser peloton roll in and will happily top up your bidons with borehole water.

---

### Return Descent via Gate Two

The final 11 kilometers are pure adrenaline. A sweeping, gradual -4% descent with panoramic vistas stretching across the Rift Valley floor toward Lake Nakuru. Keep your hands relaxed on the hoods, feather your brakes, and let the highland wind carry you back to campus!`,
    },
    {
      id: 'post-2',
      slug: 'egerton-cyclo-fest-2026-registration-schedule',
      title: 'Egerton Cyclo-Fest 2026: Official Schedule, Categories & Marshal Briefing',
      subtitle: 'Everything you need to know about Nakuru County’s premier university cycling festival happening this November.',
      excerpt:
        'From the 60km Rift Valley Enduro to the beginner 15km Campus Joyride, discover the full weekend schedule, timing chips, and hydration logistics.',
      coverImage:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuDEaaQmvS1pAWj6RDXhJL9C-bJXNtMSUmygAQ2YRZvle1OZ6rFPXIRxxz6VE9cr7JqoOqd3yznnniWmZWo6oK5eUzFjAz_YUl9Mgoiue2-V_ZcslbqY6asUO2wR9G6HTRBs0sD5pCiIppZW8aCPiMCOF5mHh5pzsvNZyUaLnsAahp00JFsKtPDver0wDshhmRZRMD0wlHxyNeBw4d_eNg2toGuK9fBirfmmePj1_4ZiBCkIiF7rK_A',
      coverImageAlt: 'Large group of cyclists starting race at university gates',
      category: 'Club News',
      authorName: 'Mercy Achieng',
      authorRole: 'Head of Logistics & Equipment',
      authorAvatar:
        'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=200&q=80',
      publishDate: 'April 2, 2026',
      readTime: '4 min read',
      isFeatured: false,
      status: 'published',
      tags: ['Cyclo-Fest', 'Racing', 'Campus Events', 'Registration'],
      content: `## Celebrating Three Years of Highland Pedaling

Egerton Campus Cruisers is thrilled to announce the official dates and race regulations for the **3rd Annual Egerton Cyclo-Fest**, scheduled for **November 14–15, 2026**.

What started in 2023 as an informal meetup of 22 students with single-speed roadsters has blossomed into Nakuru County's most anticipated collegiate cycling celebration. This year, we expect over 350 student athletes, university faculty members, and visiting cycling clubs from across Kenya.

---

### Race Categories & Courses

#### 1. The Mau Escarpment Challenge (60 KM Open)
- **Target Riders:** Experienced endurance cyclists and regional club riders.
- **Elevation:** 1,020m vertical climb.
- **Prizes:** Trophies, cash prize purse for top 3 men and women, custom finisher medals, and one year free bike maintenance.

#### 2. The Inter-Faculty Criterium (25 KM)
- **Target Riders:** Egerton University undergraduate and postgraduate students representing their faculties.
- **Format:** Fast 5-lap circuit through Kilimo Hall, Administration Circle, and Tatton Farm Avenue.

#### 3. Campus Community Joyride & Kids Loop (10 KM)
- **Target Riders:** Beginners, university staff, families, and first-time cruisers.
- **Format:** Non-competitive escorted leisure roll with music, hydration stops, and mechanical support.

---

### Weekend Schedule Highlights

| Time | Event | Venue |
|---|---|---|
| **Friday 4:00 PM** | Bike Safety Inspections & Number Bib Collection | Cruisers Pavilion Hub |
| **Saturday 7:00 AM** | Mau 60km Endurance Flag-off | Main Gate Arch |
| **Saturday 10:30 AM** | Campus Joyride & Kids Peloton | Graduation Square |
| **Saturday 2:00 PM** | Mechanical Sprint & Tyre Change Contests | Student Union Quad |
| **Sunday 9:00 AM** | Inter-Faculty Criterium Finals & Awards Gala | Kilimo Forecourt |

---

### How to Register & Bike Rentals

Student registration is subsidized at **KES 300** and includes an official race dry-fit jersey, electronic timing chip, and post-race BBQ luncheon. If you don't own a bike, our fleet of 50 Swift Pedals rental units will be available for reservation through the online portal starting October 1st.`,
    },
    {
      id: 'post-3',
      slug: 'monsoon-proof-your-commuter-chain-care-and-mudguards',
      title: 'Monsoon-Proof Your Commuter: Wet Season Chain Care & Mudguards',
      subtitle: 'How to prevent red clay build-up, preserve bottom brackets, and ride safely during highland afternoon downpours.',
      excerpt:
        'Njoro’s famous red volcanic soil transforms into peanut butter mud when the highland rains roll in. Here is the mechanic-approved protocol to protect your drivetrain.',
      coverImage:
        'https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=1200&q=80',
      coverImageAlt: 'Bike mechanic cleaning and oiling a bicycle chain in workshop',
      category: 'Maintenance',
      authorName: 'Kelvin Mwangi',
      authorRole: 'Chief Mechanic & Fleet Supervisor',
      authorAvatar:
        'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80',
      publishDate: 'March 14, 2026',
      readTime: '5 min read',
      isFeatured: false,
      status: 'published',
      tags: ['Maintenance', 'Wet Season', 'Drivetrain', 'Bike Care'],
      content: `## The Reality of Njoro Mud

Anyone who has spent a rainy season at Egerton University knows the distinctive nature of our highland volcanic loam. When dry, it's fast and dusty. When saturated by a 3:00 PM equatorial deluge, it turns into an adhesive slurry capable of packing wheel arches solid within 200 meters.

If you ride your bike daily between hostels, agricultural labs, and lecture halls, neglect is your drivetrain's worst enemy. Here is how our mechanical squad keeps the 50+ fleet rolling smoothly through the rains.

---

### 1. Ditch the Dry Lube Immediately

During the dry months (December to February), light teflon or wax-based dry lubricants are fantastic. But the first thunderstorm will wash dry lube away in minutes, leaving bare metal pins grinding against chain plates.

- **Switch to High-Viscosity Wet Lube:** Look for synthetic wet lubricants formulated for muddy conditions.
- **Application Method:** Apply one tiny drop directly to each roller on the inside run of the chain. Let it penetrate for 15 minutes, then vigorously wipe the outside plates with a clean lint-free rag. Remember: *lube belongs inside the rollers, not on the outer plates where it attracts abrasive dust.*

---

### 2. Full-Coverage Mudguards: Non-Negotiable

Clip-on "ass-saver" saddle blades might keep your back dry, but they do nothing to protect your front derailleur, bottom bracket bearings, and chainrings from spray kicked up by the front wheel.

Invest in full-wrap poly-carbonate mudguards with flexible rubber mudflaps that reach within 5 inches of the ground. Your knees, shoes, and bottom bracket will thank you.

---

### 3. The 3-Minute Post-Ride Washdown

Never let wet red clay dry and bake onto your cassette overnight. Once clay hardens, removing it requires aggressive scrubbing that risks driving grit past bearing seals.

1. **Rinse with a low-pressure bucket or hose** immediately upon returning to the hostel or workshop. Never use a high-pressure jet wash near hub bearings or headsets.
2. **Brush the cassette and chainrings** using a firm nylon brush dipped in bio-degradable dish soap solution.
3. **Dry with an old towel** and reapply a light layer of lube if you rode through heavy standing water.

Come by the Cruisers Workshop Hub every Wednesday from 3:00 PM to 6:00 PM if you need help adjusting your fenders or checking chain stretch!`,
    },
    {
      id: 'post-4',
      slug: 'from-first-ride-to-80km-century-faiths-story',
      title: 'From Borrowing a Campus Cruiser to Finishing an 80km Rift Valley Century',
      subtitle: 'How Agriculture undergrad Faith Cherono went from wobbling down Library Avenue to pacing our hardest escarpment rides.',
      excerpt:
        '“I thought cycling was only for fitness junkies until I joined a Wednesday Sunset Cruise.” Faith shares her transformative journey in the saddle.',
      coverImage:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuB6Al4949WF2CeCRzo8s0ehVgMXeNVD2qm_A2irhCEfU3Hgsb1uEJqvrORbgkd84LXkgSETsMt3B9-modqcohpUYkjXvy6-oC8RoUTFvwK88P4-TEMwhssyUfejTo9R8Rmhy69qfpAnLLkk-qsbiOj9dNNOEMvBZZyvR3edMgql4vhpVVvSHRtfWLwQkuuNFIfGkIHWmwuIYCG1kfJIrmPi4drFOuDe4FsYViQMcI3OsQPu5v3T6s8',
      coverImageAlt: 'Female student smiling proudly beside her touring bicycle',
      category: 'Rider Stories',
      authorName: 'Faith Cherono',
      authorRole: 'Student Cruiser & 3rd Year B.Sc. Agronomy',
      authorAvatar:
        'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=200&q=80',
      publishDate: 'February 20, 2026',
      readTime: '7 min read',
      isFeatured: false,
      status: 'published',
      tags: ['Student Story', 'Empowerment', 'Century Ride', 'Egerton Life'],
      content: `## Overcoming the First-Mile Fear

In September 2024, I was that student who watched cyclists glide past the Library with a mixture of envy and intimidation. I hadn’t touched a bicycle since primary school. The thought of clipping into pedals, navigating gravel potholes, or tackling Njoro's hill climbs felt like a recipe for scraped knees and public embarrassment.

One Wednesday afternoon, my hostel roommate dragged me to the Cruisers Hub. The marshals weren't intimidating athletes in skin-tight kits; they were friendly fellow students playing Afrobeats, adjusting saddles, and demonstrating how simple hand signals work.

They gave me a step-through campus commuter, adjusted the seat so my feet touched the ground comfortably, and had me practice slow figure-eights on the Pavilion lawn. Within 30 minutes, the childhood muscle memory came rushing back.

> "Cycling didn't just give me faster transport to 7 AM lectures; it gave me mental clarity during exam weeks and a sisterhood of adventurous women on campus."
> — Faith Cherono

---

### The Progression: Small Wins Every Week

- **Week 2:** Completed the 8km beginner loop to Lord Egerton Castle. My quads burned on the return climb, but the marshal rode right beside me matching my pace without judgment.
- **Month 2:** Joined the Saturday 22km Lake View cruise. For the first time, I felt the thrill of descending smooth winding escarpment curves.
- **Month 5:** Attended the club's "Women on Wheels" mechanical clinic. Learned to change an inner tube in under 6 minutes and adjust brake cable tension.
- **Month 14:** Registered for the official 80km Rift Valley Century expedition.

---

### The Century Day: 80 Kilometers Across Nakuru

On race morning, standing at the start line at 6:30 AM amidst 90 other riders with mist rolling across the Mau hills, I was nervous but prepared.

The first 40km felt like flying in a disciplined paceline. But at Kilometer 58, during the brutal 9% climb past Mau Narok, my legs began to cramp. In competitive sports, that's where you get left behind. But in Campus Cruisers, our "No Rider Left Behind" ethos isn't just a marketing slogan. 

Two marshals, Kevin and Mercy, dropped back to flank me. They handed me an electrolyte tablet, talked me through steady breathing, and shielded me from the headwind until we crested the plateau.

Crossing the finish line back at Egerton Pavilion with the entire club cheering remains one of the proudest milestones of my university life. If you're a student sitting on the fence about joining a ride, take that first step. Your bike is waiting!`,
    },
  ],
};

// ── DEFAULT SETTINGS & SEO CONTENT ───────────────────────────────────────────

export const DEFAULT_SETTINGS_CONTENT: EgertonSettingsContent = {
  primaryLogoUrl:
    'https://lh3.googleusercontent.com/aida/AEtjO1WDVwsQ-rlw9VbUQgXEisthrhImm1ebiJD1uuFe0m6d7HREeR7xcI3OG0JBeHLLq7Kw4HU6OLLwwwEt-FmBCT-XAb3gXXPDf_VOYKLLU43B29s7JJIoeCOA4oAjSTVD7W3pnXgnBrcqynjKW3c7-aQR1RuXnMiWQoynOhFLv6kJ_MlTaWY6ZemoMnDVH-vZtSCNUGqjyBqoR3P-EC2JRZYnreuoRx16kaTRKOwTGx0t2yeq4hsj390Z',
  alternateLogoUrl:
    'https://lh3.googleusercontent.com/aida/AEtjO1WDVwsQ-rlw9VbUQgXEisthrhImm1ebiJD1uuFe0m6d7HREeR7xcI3OG0JBeHLLq7Kw4HU6OLLwwwEt-FmBCT-XAb3gXXPDf_VOYKLLU43B29s7JJIoeCOA4oAjSTVD7W3pnXgnBrcqynjKW3c7-aQR1RuXnMiWQoynOhFLv6kJ_MlTaWY6ZemoMnDVH-vZtSCNUGqjyBqoR3P-EC2JRZYnreuoRx16kaTRKOwTGx0t2yeq4hsj390Z',
  mobileLogoUrl:
    'https://lh3.googleusercontent.com/aida/AEtjO1WDVwsQ-rlw9VbUQgXEisthrhImm1ebiJD1uuFe0m6d7HREeR7xcI3OG0JBeHLLq7Kw4HU6OLLwwwEt-FmBCT-XAb3gXXPDf_VOYKLLU43B29s7JJIoeCOA4oAjSTVD7W3pnXgnBrcqynjKW3c7-aQR1RuXnMiWQoynOhFLv6kJ_MlTaWY6ZemoMnDVH-vZtSCNUGqjyBqoR3P-EC2JRZYnreuoRx16kaTRKOwTGx0t2yeq4hsj390Z',
  faviconUrl: '/favicon.ico',
  ogImageUrl:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuABh1N3yXS3rCQmcTVy0PHeg9PdfDDf05jPfKBck6pzaMpgv-406eA64MaB502b4UBxEG8YXS9yvzxYhOesZdZifxK3_cjMUmBQNnKKiUyHtdtXaMvszSO2zxjK9nqby5nyEYV0C8ZJki9wInLFYSK7lQjPOdg9Ou9LAnjAFvmVYx6eJN1vaG554_6NmDpyIZRwss9mjE0jE2ezFBs9jGujYwZvRYCzrmxVgBSPmXsAnI5fVUzIDms',
  metaTitle: 'Egerton Campus Cruisers | Student Bike Rentals & Trail Expeditions',
  metaDescription:
    'The official student cycling collective at Egerton University Main Campus, Njoro. Student bike rentals, weekend trail rides to Lord Egerton Castle & Tatton Farm, and Rift Valley outdoor culture.',
  metaKeywords: [
    'Egerton University cycling',
    'Campus Cruisers Njoro',
    'Egerton bike rental',
    'Lord Egerton Castle ride',
    'Tatton Farm cycling',
    'CycleFlow Egerton',
    'student transport Egerton',
    'Rift Valley mountain biking',
  ],
  canonicalUrl: 'https://cycleflow.co.ke/egerton',
  contactEmail: 'cruisers@egerton.ac.ke',
  contactPhone: '+254 51 2217781',
  whatsappNumber: '+254 700 123 456',
  primaryColor: '#F47A20',
  secondaryColor: '#174D3A',
};

// ── UNIFIED CMS DEFAULT STORE ─────────────────────────────────────────────────

export const DEFAULT_CMS_CONTENT_MAP: EgertonCmsDocMap = {
  home: DEFAULT_HOME_CONTENT,
  about: DEFAULT_ABOUT_CONTENT,
  rides: DEFAULT_RIDES_CONTENT,
  events: DEFAULT_EVENTS_CONTENT,
  navigation: DEFAULT_NAV_CONTENT,
  footer: DEFAULT_FOOTER_CONTENT,
  gallery: DEFAULT_GALLERY_CONTENT,
  blog: DEFAULT_BLOG_CONTENT,
  settings: DEFAULT_SETTINGS_CONTENT,
};


