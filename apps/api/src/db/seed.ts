import type { BrandThemeTokens } from '@kitchenroof/shared-contracts';
import type { DbClient } from './client.js';
import { hashStaffPin } from '../lib/crypto.js';
import { haversineDistanceKm } from '../lib/geo.js';

interface SeedBrand {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  cuisineSummary: string;
  prepStation: string;
  logoUrl: string;
  bannerUrl: string;
  ratingAvg: number;
  ratingCount: number;
  sortOrder: number;
  themeTokens: BrandThemeTokens;
}

const KITCHEN_ID = 'kitchen_blr_01';
const KITCHEN_LAT = 12.9716;
const KITCHEN_LNG = 77.6412;

const SEED_BRANDS: SeedBrand[] = [
  {
    id: 'brand_biryani',
    slug: 'nizam-dum-house',
    name: "Nizam's Dum House",
    tagline: 'Slow-cooked saffron dum biryanis & charcoal kebabs',
    cuisineSummary: 'Hyderabadi • Mughlai • Charcoal Kebabs',
    prepStation: 'STATION_DUM_TANDOOR',
    logoUrl:
      'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=400&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=1200&q=80',
    ratingAvg: 4.7,
    ratingCount: 1840,
    sortOrder: 1,
    themeTokens: {
      primaryHex: '#B45309',
      secondaryHex: '#450A0A',
      accentHex: '#D97706',
      surfaceTintLightHex: '#FEF3C7',
      surfaceTintDarkHex: '#2A1608',
      badgeTextHex: '#92400E',
      accentDecorativeLightHex: '#D97706',
      accentDecorativeDarkHex: '#F59E0B',
      ctaBgLightHex: '#B45309',
      ctaTextLightHex: '#FFFFFF',
      ctaBgDarkHex: '#F59E0B',
      ctaTextDarkHex: '#18181B',
      heroBgLightHex: '#450A0A',
      heroTextLightHex: '#FEF3C7',
      heroBgDarkHex: '#2A0808',
      heroTextDarkHex: '#FEF3C7',
      softBgLightHex: '#FEF3C7',
      softTextLightHex: '#92400E',
      softBgDarkHex: '#2A1608',
      softTextDarkHex: '#FCD34D',
    },
  },
  {
    id: 'brand_burgers',
    slug: 'smash-and-stack',
    name: 'Smash & Stack',
    tagline: 'Lacy-edge double smash burgers & peri-peri crinkle fries',
    cuisineSummary: 'American Smash Burgers • Loaded Fries • Tenders',
    prepStation: 'STATION_GRILL_FRY',
    logoUrl:
      'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=400&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=1200&q=80',
    ratingAvg: 4.6,
    ratingCount: 1420,
    sortOrder: 2,
    themeTokens: {
      primaryHex: '#DC2626',
      secondaryHex: '#18181B',
      accentHex: '#DC2626',
      surfaceTintLightHex: '#FEE2E2',
      surfaceTintDarkHex: '#2D0C0C',
      badgeTextHex: '#B91C1C',
      accentDecorativeLightHex: '#DC2626',
      accentDecorativeDarkHex: '#F87171',
      ctaBgLightHex: '#DC2626',
      ctaTextLightHex: '#FFFFFF',
      ctaBgDarkHex: '#B91C1C',
      ctaTextDarkHex: '#FFFFFF',
      heroBgLightHex: '#18181B',
      heroTextLightHex: '#FCA5A5',
      heroBgDarkHex: '#0F0F12',
      heroTextDarkHex: '#FCA5A5',
      softBgLightHex: '#FEE2E2',
      softTextLightHex: '#B91C1C',
      softBgDarkHex: '#2D0C0C',
      softTextDarkHex: '#FCA5A5',
    },
  },
  {
    id: 'brand_asian',
    slug: 'wok-and-flame',
    name: 'Wok & Flame',
    tagline: 'High-protein wok-tossed bowls, crystal dim sum & Sichuan noodles',
    cuisineSummary: 'Pan-Asian • High-Protein Bowls • Dim Sum',
    prepStation: 'STATION_WOK',
    logoUrl:
      'https://images.unsplash.com/photo-1555126634-323283e090fa?auto=format&fit=crop&w=400&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=1200&q=80',
    ratingAvg: 4.6,
    ratingCount: 980,
    sortOrder: 3,
    themeTokens: {
      primaryHex: '#0F766E',
      secondaryHex: '#042F2E',
      accentHex: '#0D9488',
      surfaceTintLightHex: '#CCFBF1',
      surfaceTintDarkHex: '#082623',
      badgeTextHex: '#115E59',
      accentDecorativeLightHex: '#0D9488',
      accentDecorativeDarkHex: '#2DD4BF',
      ctaBgLightHex: '#0F766E',
      ctaTextLightHex: '#FFFFFF',
      ctaBgDarkHex: '#2DD4BF',
      ctaTextDarkHex: '#09090B',
      heroBgLightHex: '#042F2E',
      heroTextLightHex: '#99F6E4',
      heroBgDarkHex: '#031E1D',
      heroTextDarkHex: '#99F6E4',
      softBgLightHex: '#CCFBF1',
      softTextLightHex: '#115E59',
      softBgDarkHex: '#082623',
      softTextDarkHex: '#5EEAD4',
    },
  },
  {
    id: 'brand_desserts',
    slug: 'sweet-vault',
    name: 'Sweet Vault',
    tagline: 'Molten Belgian brownie jars, Indian fusion mithai & thick shakes',
    cuisineSummary: 'Desserts • Thick Shakes • Mithai Jars',
    prepStation: 'STATION_COLD_DESSERT',
    logoUrl:
      'https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=80',
    bannerUrl:
      'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=1200&q=80',
    ratingAvg: 4.8,
    ratingCount: 2150,
    sortOrder: 4,
    themeTokens: {
      primaryHex: '#9333EA',
      secondaryHex: '#581C87',
      accentHex: '#9333EA',
      surfaceTintLightHex: '#F3E8FF',
      surfaceTintDarkHex: '#220E36',
      badgeTextHex: '#6B21A8',
      accentDecorativeLightHex: '#9333EA',
      accentDecorativeDarkHex: '#C084FC',
      ctaBgLightHex: '#9333EA',
      ctaTextLightHex: '#FFFFFF',
      ctaBgDarkHex: '#C084FC',
      ctaTextDarkHex: '#09090B',
      heroBgLightHex: '#FFFBEB',
      heroTextLightHex: '#581C87',
      heroBgDarkHex: '#220E36',
      heroTextDarkHex: '#F3E8FF',
      softBgLightHex: '#F3E8FF',
      softTextLightHex: '#6B21A8',
      softBgDarkHex: '#220E36',
      softTextDarkHex: '#D8B4FE',
    },
  },
];

interface SeedCategory {
  id: string;
  brandId: string;
  name: string;
  description: string | null;
  sortOrder: number;
}

const SEED_CATEGORIES: SeedCategory[] = [
  { id: 'cat_biryani_dum', brandId: 'brand_biryani', name: 'Royal Dum Biryanis', description: 'Sealed handi slow-cooked with aged basmati', sortOrder: 1 },
  { id: 'cat_biryani_kebabs', brandId: 'brand_biryani', name: 'Charcoal Kebabs', description: 'Tandoor-seared starters', sortOrder: 2 },
  { id: 'cat_biryani_sides', brandId: 'brand_biryani', name: 'Raita & Coolers', description: 'Handcrafted accompaniments', sortOrder: 3 },

  { id: 'cat_burger_smashes', brandId: 'brand_burgers', name: 'Signature Smash Burgers', description: 'Crisp-edged patties on toasted brioche', sortOrder: 1 },
  { id: 'cat_burger_sides', brandId: 'brand_burgers', name: 'Tenders & Sides', description: 'Crispy bites and dips', sortOrder: 2 },

  { id: 'cat_wok_bowls', brandId: 'brand_asian', name: 'High-Protein Rice Bowls', description: 'Balanced macro bowls tossed fresh', sortOrder: 1 },
  { id: 'cat_wok_noodles', brandId: 'brand_asian', name: 'Wok Noodles & Dim Sum', description: 'Fiery wok specialties & steamed baskets', sortOrder: 2 },
  { id: 'cat_wok_sides', brandId: 'brand_asian', name: 'Slaws & Iced Teas', description: 'Crisp palate cleansers', sortOrder: 3 },

  { id: 'cat_sweet_jars', brandId: 'brand_desserts', name: 'Molten Dessert Jars', description: 'Warm & chilled signature jars', sortOrder: 1 },
  { id: 'cat_sweet_shakes', brandId: 'brand_desserts', name: 'Thick Shakes & Bites', description: 'Creamy shakes & mini sweet cravings', sortOrder: 2 },
];

interface SeedMenuItem {
  id: string;
  brandId: string;
  categoryId: string;
  slug: string;
  name: string;
  description: string;
  imageUrl: string;
  basePricePaise: number;
  fssaiMark: 'VEG' | 'NON_VEG' | 'EGG';
  dietaryTags: string[];
  spiceLevel: 'NONE' | 'MILD' | 'MEDIUM' | 'FIERY';
  allergens: string[];
  macros: {
    caloriesKcal: number;
    proteinGrams: number;
    carbsGrams: number;
    fatGrams: number;
    fiberGrams?: number;
    servingSizeLabel: string;
  };
  prepMinutes: number;
  ingredientKey: string | null;
  isBestseller: boolean;
  isLowTicketAddon: boolean;
  sortOrder: number;
  modifierGroups?: Array<{
    id: string;
    title: string;
    selectionType: 'SINGLE' | 'MULTI';
    minSelect: number;
    maxSelect: number;
    sortOrder: number;
    options: Array<{
      id: string;
      name: string;
      priceDeltaPaise: number;
      fssaiMark: 'VEG' | 'NON_VEG' | 'EGG';
      ingredientKey: string | null;
      isDefault: boolean;
      sortOrder: number;
    }>;
  }>;
  comboOffer?: {
    id: string;
    title: string;
    subtitle: string;
    includedSideName: string;
    includedDrinkName: string;
    bundlePriceDeltaPaise: number;
    standaloneTotalPaise: number;
    ingredientKey: string | null;
  };
}

const SEED_ITEMS: SeedMenuItem[] = [
  // Nizam's Dum House
  {
    id: 'item_biryani_chicken',
    brandId: 'brand_biryani',
    categoryId: 'cat_biryani_dum',
    slug: 'hyderabadi-chicken-dum-biryani',
    name: 'Hyderabadi Chicken Dum Biryani',
    description: 'Saffron-infused aged basmati layered over bone-in marinated chicken, crispy birista, and mint.',
    imageUrl: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 34_900,
    fssaiMark: 'NON_VEG',
    dietaryTags: ['NON_VEG', 'HALAL', 'HIGH_PROTEIN'],
    spiceLevel: 'MEDIUM',
    allergens: ['DAIRY', 'NUTS'],
    macros: { caloriesKcal: 680, proteinGrams: 34, carbsGrams: 74, fatGrams: 24, fiberGrams: 4, servingSizeLabel: '450g Handi' },
    prepMinutes: 14,
    ingredientKey: 'basmati_chicken',
    isBestseller: true,
    isLowTicketAddon: false,
    sortOrder: 1,
    modifierGroups: [
      {
        id: 'mg_biryani_chk_size',
        title: 'Portion Size',
        selectionType: 'SINGLE',
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 1,
        options: [
          { id: 'mo_biryani_chk_single', name: 'Single Handi (450g)', priceDeltaPaise: 0, fssaiMark: 'NON_VEG', ingredientKey: null, isDefault: true, sortOrder: 1 },
          { id: 'mo_biryani_chk_jumbo', name: 'Jumbo Handi (700g)', priceDeltaPaise: 16_000, fssaiMark: 'NON_VEG', ingredientKey: null, isDefault: false, sortOrder: 2 },
        ],
      },
      {
        id: 'mg_biryani_chk_addons',
        title: 'Nizami Add-Ons',
        selectionType: 'MULTI',
        minSelect: 0,
        maxSelect: 3,
        sortOrder: 2,
        options: [
          { id: 'mo_biryani_extra_salan', name: 'Extra Mirchi Ka Salan', priceDeltaPaise: 3_500, fssaiMark: 'VEG', ingredientKey: 'peanut_salan', isDefault: false, sortOrder: 1 },
          { id: 'mo_biryani_boiled_egg', name: 'Masala Boiled Egg', priceDeltaPaise: 2_500, fssaiMark: 'EGG', ingredientKey: 'boiled_egg', isDefault: false, sortOrder: 2 },
          { id: 'mo_biryani_cashew', name: 'Ghee Roasted Cashews', priceDeltaPaise: 4_500, fssaiMark: 'VEG', ingredientKey: 'cashew_topping', isDefault: false, sortOrder: 3 },
        ],
      },
    ],
    comboOffer: {
      id: 'combo_biryani_chk',
      title: 'Make it a Royal Meal',
      subtitle: '+ Burhani Raita + Masala Thums Up (Save ₹41)',
      includedSideName: 'Burhani Garlic Raita',
      includedDrinkName: 'Masala Thums Up (250ml)',
      bundlePriceDeltaPaise: 9_900,
      standaloneTotalPaise: 14_000,
      ingredientKey: 'raita_dairy',
    },
  },
  {
    id: 'item_biryani_paneer',
    brandId: 'brand_biryani',
    categoryId: 'cat_biryani_dum',
    slug: 'paneer-tikka-dum-biryani',
    name: 'Paneer Tikka Dum Biryani',
    description: 'Tandoor-charred malai paneer cubes tucked into fragrant saffron basmati with rose water.',
    imageUrl: 'https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 31_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG', 'HIGH_PROTEIN'],
    spiceLevel: 'MEDIUM',
    allergens: ['DAIRY'],
    macros: { caloriesKcal: 620, proteinGrams: 26, carbsGrams: 70, fatGrams: 25, fiberGrams: 5, servingSizeLabel: '430g Handi' },
    prepMinutes: 13,
    ingredientKey: 'paneer_block',
    isBestseller: true,
    isLowTicketAddon: false,
    sortOrder: 2,
    modifierGroups: [
      {
        id: 'mg_biryani_pan_size',
        title: 'Portion Size',
        selectionType: 'SINGLE',
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 1,
        options: [
          { id: 'mo_biryani_pan_single', name: 'Single Handi (430g)', priceDeltaPaise: 0, fssaiMark: 'VEG', ingredientKey: null, isDefault: true, sortOrder: 1 },
          { id: 'mo_biryani_pan_jumbo', name: 'Jumbo Handi (680g)', priceDeltaPaise: 14_000, fssaiMark: 'VEG', ingredientKey: null, isDefault: false, sortOrder: 2 },
        ],
      },
    ],
    comboOffer: {
      id: 'combo_biryani_pan',
      title: 'Make it a Royal Veg Meal',
      subtitle: '+ Burhani Raita + Mint Masala Chaas (Save ₹39)',
      includedSideName: 'Burhani Garlic Raita',
      includedDrinkName: 'Mint Masala Chaas',
      bundlePriceDeltaPaise: 8_900,
      standaloneTotalPaise: 12_800,
      ingredientKey: 'raita_dairy',
    },
  },
  {
    id: 'item_biryani_mutton',
    brandId: 'brand_biryani',
    categoryId: 'cat_biryani_dum',
    slug: 'nizami-mutton-shahi-biryani',
    name: 'Nizami Mutton Shahi Biryani',
    description: 'Slow-braised goat cuts cooked kachchi-style under whole wheat dough seal with fiery green chilies.',
    imageUrl: 'https://images.unsplash.com/photo-1642821373181-696a54913e93?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 42_900,
    fssaiMark: 'NON_VEG',
    dietaryTags: ['NON_VEG', 'HALAL', 'HIGH_PROTEIN'],
    spiceLevel: 'FIERY',
    allergens: ['DAIRY', 'NUTS'],
    macros: { caloriesKcal: 740, proteinGrams: 36, carbsGrams: 72, fatGrams: 31, fiberGrams: 3, servingSizeLabel: '470g Handi' },
    prepMinutes: 16,
    ingredientKey: 'mutton_dum',
    isBestseller: false,
    isLowTicketAddon: false,
    sortOrder: 3,
    comboOffer: {
      id: 'combo_biryani_mut',
      title: 'Make it a Shahi Feast',
      subtitle: '+ Extra Salan + Masala Thums Up (Save ₹45)',
      includedSideName: 'Mirchi Ka Salan',
      includedDrinkName: 'Masala Thums Up (250ml)',
      bundlePriceDeltaPaise: 9_900,
      standaloneTotalPaise: 14_400,
      ingredientKey: null,
    },
  },
  {
    id: 'item_biryani_kebab',
    brandId: 'brand_biryani',
    categoryId: 'cat_biryani_kebabs',
    slug: 'charcoal-chicken-galouti-kebab',
    name: 'Charcoal Chicken Galouti Kebab (6 pcs)',
    description: 'Melt-in-mouth smoked chicken medallions served with mint-coriander chutney and pickled onions.',
    imageUrl: 'https://images.unsplash.com/photo-1599487488170-d11ec9c172f0?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 27_900,
    fssaiMark: 'NON_VEG',
    dietaryTags: ['NON_VEG', 'HALAL', 'HIGH_PROTEIN'],
    spiceLevel: 'MILD',
    allergens: ['DAIRY'],
    macros: { caloriesKcal: 410, proteinGrams: 32, carbsGrams: 12, fatGrams: 24, fiberGrams: 2, servingSizeLabel: '240g (6 pcs)' },
    prepMinutes: 12,
    ingredientKey: 'chicken_mince',
    isBestseller: false,
    isLowTicketAddon: false,
    sortOrder: 4,
  },
  {
    id: 'item_biryani_chaas',
    brandId: 'brand_biryani',
    categoryId: 'cat_biryani_sides',
    slug: 'mint-masala-chaas',
    name: 'Mint Masala Chaas (Buttermilk)',
    description: 'Chilled spiced buttermilk tempered with roasted cumin, curry leaves, and fresh pudina.',
    imageUrl: 'https://images.unsplash.com/photo-1626074353765-517a681e40be?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 5_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG'],
    spiceLevel: 'NONE',
    allergens: ['DAIRY'],
    macros: { caloriesKcal: 95, proteinGrams: 4, carbsGrams: 8, fatGrams: 5, fiberGrams: 0, servingSizeLabel: '250ml Bottle' },
    prepMinutes: 3,
    ingredientKey: 'raita_dairy',
    isBestseller: false,
    isLowTicketAddon: true,
    sortOrder: 5,
  },
  {
    id: 'item_biryani_raita',
    brandId: 'brand_biryani',
    categoryId: 'cat_biryani_sides',
    slug: 'burhani-garlic-raita',
    name: 'Burhani Garlic Raita',
    description: 'Creamy beaten curd infused with roasted garlic, black salt, and Kashmiri chili dust.',
    imageUrl: 'https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 4_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG'],
    spiceLevel: 'MILD',
    allergens: ['DAIRY'],
    macros: { caloriesKcal: 110, proteinGrams: 5, carbsGrams: 9, fatGrams: 6, fiberGrams: 0, servingSizeLabel: '150ml Tub' },
    prepMinutes: 2,
    ingredientKey: 'raita_dairy',
    isBestseller: false,
    isLowTicketAddon: true,
    sortOrder: 6,
  },

  // Smash & Stack
  {
    id: 'item_burger_truffle',
    brandId: 'brand_burgers',
    categoryId: 'cat_burger_smashes',
    slug: 'truffle-double-smash-burger',
    name: 'Truffle Double Smash Burger',
    description: 'Twin seared chicken smash patties, aged cheddar, caramelized onions, and black truffle aioli in potato brioche.',
    imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 32_900,
    fssaiMark: 'NON_VEG',
    dietaryTags: ['NON_VEG', 'HALAL', 'HIGH_PROTEIN'],
    spiceLevel: 'MILD',
    allergens: ['DAIRY', 'GLUTEN', 'SESAME'],
    macros: { caloriesKcal: 640, proteinGrams: 35, carbsGrams: 46, fatGrams: 34, fiberGrams: 3, servingSizeLabel: '290g Burger' },
    prepMinutes: 11,
    ingredientKey: 'truffle_patty',
    isBestseller: true,
    isLowTicketAddon: false,
    sortOrder: 1,
    modifierGroups: [
      {
        id: 'mg_burger_trf_bun',
        title: 'Bun Preference',
        selectionType: 'SINGLE',
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 1,
        options: [
          { id: 'mo_burger_brioche', name: 'Toasted Potato Brioche', priceDeltaPaise: 0, fssaiMark: 'VEG', ingredientKey: null, isDefault: true, sortOrder: 1 },
          { id: 'mo_burger_lettuce', name: 'Crisp Iceberg Lettuce Wrap', priceDeltaPaise: 0, fssaiMark: 'VEG', ingredientKey: null, isDefault: false, sortOrder: 2 },
        ],
      },
      {
        id: 'mg_burger_trf_addons',
        title: 'Stack Add-Ons',
        selectionType: 'MULTI',
        minSelect: 0,
        maxSelect: 3,
        sortOrder: 2,
        options: [
          { id: 'mo_burger_truffle_mayo', name: 'Extra Truffle Mayo Dip', priceDeltaPaise: 4_500, fssaiMark: 'VEG', ingredientKey: 'truffle_mayo', isDefault: false, sortOrder: 1 },
          { id: 'mo_burger_cheddar', name: 'Double Aged Cheddar', priceDeltaPaise: 4_000, fssaiMark: 'VEG', ingredientKey: 'cheddar_slice', isDefault: false, sortOrder: 2 },
          { id: 'mo_burger_jalapeno', name: 'Pickled Jalapenos', priceDeltaPaise: 3_000, fssaiMark: 'VEG', ingredientKey: null, isDefault: false, sortOrder: 3 },
        ],
      },
    ],
    comboOffer: {
      id: 'combo_burger_trf',
      title: 'Make it a Smash Meal',
      subtitle: '+ Peri-Peri Crinkle Fries + Coke Zero (Save ₹49)',
      includedSideName: 'Peri-Peri Crinkle Fries',
      includedDrinkName: 'Coke Zero Can (300ml)',
      bundlePriceDeltaPaise: 10_900,
      standaloneTotalPaise: 15_800,
      ingredientKey: 'crinkle_fries',
    },
  },
  {
    id: 'item_burger_crispy_veg',
    brandId: 'brand_burgers',
    categoryId: 'cat_burger_smashes',
    slug: 'crispy-herb-cheese-smash-burger',
    name: 'Crispy Herb & Cheese Smash Burger',
    description: 'Golden herb-crusted potato & edamame smash patty with molten cheddar, dill pickles, and chipotle slaw.',
    imageUrl: 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 24_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG'],
    spiceLevel: 'MEDIUM',
    allergens: ['DAIRY', 'GLUTEN', 'SESAME'],
    macros: { caloriesKcal: 530, proteinGrams: 18, carbsGrams: 54, fatGrams: 26, fiberGrams: 5, servingSizeLabel: '260g Burger' },
    prepMinutes: 10,
    ingredientKey: 'herb_patty',
    isBestseller: true,
    isLowTicketAddon: false,
    sortOrder: 2,
    comboOffer: {
      id: 'combo_burger_veg',
      title: 'Make it a Smash Meal',
      subtitle: '+ Peri-Peri Crinkle Fries + Iced Lemon Soda (Save ₹40)',
      includedSideName: 'Peri-Peri Crinkle Fries',
      includedDrinkName: 'Fresh Lime Fizz',
      bundlePriceDeltaPaise: 9_900,
      standaloneTotalPaise: 13_900,
      ingredientKey: 'crinkle_fries',
    },
  },
  {
    id: 'item_burger_nashville',
    brandId: 'brand_burgers',
    categoryId: 'cat_burger_smashes',
    slug: 'nashville-fiery-chicken-burger',
    name: 'Nashville Fiery Chicken Burger',
    description: 'Buttermilk-brined fried chicken thigh glazed in ghost-pepper cayenne oil with cooling ranch slaw.',
    imageUrl: 'https://images.unsplash.com/photo-1606755962773-d324e0a13086?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 29_900,
    fssaiMark: 'NON_VEG',
    dietaryTags: ['NON_VEG', 'HALAL', 'HIGH_PROTEIN'],
    spiceLevel: 'FIERY',
    allergens: ['GLUTEN', 'EGG', 'DAIRY'],
    macros: { caloriesKcal: 610, proteinGrams: 31, carbsGrams: 48, fatGrams: 32, fiberGrams: 2, servingSizeLabel: '280g Burger' },
    prepMinutes: 12,
    ingredientKey: 'crispy_chicken',
    isBestseller: false,
    isLowTicketAddon: false,
    sortOrder: 3,
  },
  {
    id: 'item_burger_tenders',
    brandId: 'brand_burgers',
    categoryId: 'cat_burger_sides',
    slug: 'cajun-chicken-tenders',
    name: 'Cajun Chicken Tenders (5 pcs)',
    description: 'Crunchy panko-dusted chicken strips seasoned with smoked paprika and Cajun spice.',
    imageUrl: 'https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 23_900,
    fssaiMark: 'NON_VEG',
    dietaryTags: ['NON_VEG', 'HALAL', 'HIGH_PROTEIN'],
    spiceLevel: 'MEDIUM',
    allergens: ['GLUTEN'],
    macros: { caloriesKcal: 430, proteinGrams: 29, carbsGrams: 24, fatGrams: 22, fiberGrams: 2, servingSizeLabel: '220g (5 pcs)' },
    prepMinutes: 9,
    ingredientKey: 'crispy_chicken',
    isBestseller: false,
    isLowTicketAddon: false,
    sortOrder: 4,
  },
  {
    id: 'item_burger_peri_fries',
    brandId: 'brand_burgers',
    categoryId: 'cat_burger_sides',
    slug: 'peri-peri-crinkle-fries-mini',
    name: 'Peri-Peri Crinkle Fries (Mini)',
    description: 'Crispy skin-on crinkle fries dusted in African bird-eye peri-peri seasoning.',
    imageUrl: 'https://images.unsplash.com/photo-1576107232684-1279f390859f?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 8_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG', 'VEGAN'],
    spiceLevel: 'MEDIUM',
    allergens: [],
    macros: { caloriesKcal: 260, proteinGrams: 4, carbsGrams: 34, fatGrams: 12, fiberGrams: 3, servingSizeLabel: '120g Pack' },
    prepMinutes: 5,
    ingredientKey: 'crinkle_fries',
    isBestseller: false,
    isLowTicketAddon: true,
    sortOrder: 5,
  },
  {
    id: 'item_burger_garlic_dip',
    brandId: 'brand_burgers',
    categoryId: 'cat_burger_sides',
    slug: 'roasted-garlic-herb-dip',
    name: 'Roasted Garlic Herb Dip',
    description: 'House-whipped garlic & chive dip perfect for fries, tenders, and burgers.',
    imageUrl: 'https://images.unsplash.com/photo-1585238342024-78d387f4a707?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 3_500,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG'],
    spiceLevel: 'NONE',
    allergens: ['DAIRY'],
    macros: { caloriesKcal: 120, proteinGrams: 2, carbsGrams: 3, fatGrams: 11, fiberGrams: 0, servingSizeLabel: '50ml Cup' },
    prepMinutes: 1,
    ingredientKey: null,
    isBestseller: false,
    isLowTicketAddon: true,
    sortOrder: 6,
  },

  // Wok & Flame
  {
    id: 'item_wok_teriyaki_bowl',
    brandId: 'brand_asian',
    categoryId: 'cat_wok_bowls',
    slug: 'high-protein-teriyaki-chicken-bowl',
    name: 'High-Protein Teriyaki Chicken Rice Bowl',
    description: 'Char-grilled glazed chicken breast, steamed edamame, bok choy, and toasted sesame over warm rice.',
    imageUrl: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 33_900,
    fssaiMark: 'NON_VEG',
    dietaryTags: ['NON_VEG', 'HALAL', 'HIGH_PROTEIN'],
    spiceLevel: 'MILD',
    allergens: ['SOY', 'SESAME'],
    macros: { caloriesKcal: 540, proteinGrams: 36, carbsGrams: 58, fatGrams: 16, fiberGrams: 6, servingSizeLabel: '420g Bowl' },
    prepMinutes: 10,
    ingredientKey: 'teriyaki_chicken',
    isBestseller: true,
    isLowTicketAddon: false,
    sortOrder: 1,
    modifierGroups: [
      {
        id: 'mg_wok_base_grain',
        title: 'Choose Base Grain',
        selectionType: 'SINGLE',
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 1,
        options: [
          { id: 'mo_wok_jasmine', name: 'Steamed Jasmine Rice', priceDeltaPaise: 0, fssaiMark: 'VEG', ingredientKey: null, isDefault: true, sortOrder: 1 },
          { id: 'mo_wok_brown_rice', name: 'High-Fiber Brown Rice', priceDeltaPaise: 2_500, fssaiMark: 'VEG', ingredientKey: null, isDefault: false, sortOrder: 2 },
          { id: 'mo_wok_cauliflower', name: 'Low-Carb Cauliflower Rice', priceDeltaPaise: 4_000, fssaiMark: 'VEG', ingredientKey: 'cauliflower_rice', isDefault: false, sortOrder: 3 },
        ],
      },
      {
        id: 'mg_wok_toppings',
        title: 'Protein & Crunch Boost',
        selectionType: 'MULTI',
        minSelect: 0,
        maxSelect: 2,
        sortOrder: 2,
        options: [
          { id: 'mo_wok_soft_egg', name: 'Ajitama Soft-Boiled Egg', priceDeltaPaise: 3_000, fssaiMark: 'EGG', ingredientKey: 'boiled_egg', isDefault: false, sortOrder: 1 },
          { id: 'mo_wok_extra_tofu', name: 'Crispy Sesame Tofu', priceDeltaPaise: 5_500, fssaiMark: 'VEG', ingredientKey: 'tofu_edamame', isDefault: false, sortOrder: 2 },
        ],
      },
    ],
    comboOffer: {
      id: 'combo_wok_teriyaki',
      title: 'Make it a Wok Combo',
      subtitle: '+ 2 pcs Crystal Dim Sum + Yuzu Iced Tea (Save ₹46)',
      includedSideName: 'Crystal Veg Dim Sum (2 pcs)',
      includedDrinkName: 'Yuzu Mint Iced Tea',
      bundlePriceDeltaPaise: 9_900,
      standaloneTotalPaise: 14_500,
      ingredientKey: 'dimsum_basket',
    },
  },
  {
    id: 'item_wok_tofu_bowl',
    brandId: 'brand_asian',
    categoryId: 'cat_wok_bowls',
    slug: 'crispy-tofu-edamame-sesame-bowl',
    name: 'Crispy Tofu & Edamame Sesame Bowl',
    description: 'Golden wok-crisped organic tofu, shelled edamame, charred broccoli, and ginger-soy glaze.',
    imageUrl: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 29_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG', 'VEGAN', 'HIGH_PROTEIN'],
    spiceLevel: 'MILD',
    allergens: ['SOY', 'SESAME'],
    macros: { caloriesKcal: 490, proteinGrams: 28, carbsGrams: 54, fatGrams: 17, fiberGrams: 8, servingSizeLabel: '410g Bowl' },
    prepMinutes: 10,
    ingredientKey: 'tofu_edamame',
    isBestseller: true,
    isLowTicketAddon: false,
    sortOrder: 2,
    modifierGroups: [
      {
        id: 'mg_wok_tofu_grain',
        title: 'Choose Base Grain',
        selectionType: 'SINGLE',
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 1,
        options: [
          { id: 'mo_wok_tofu_jasmine', name: 'Steamed Jasmine Rice', priceDeltaPaise: 0, fssaiMark: 'VEG', ingredientKey: null, isDefault: true, sortOrder: 1 },
          { id: 'mo_wok_tofu_brown', name: 'High-Fiber Brown Rice', priceDeltaPaise: 2_500, fssaiMark: 'VEG', ingredientKey: null, isDefault: false, sortOrder: 2 },
        ],
      },
    ],
    comboOffer: {
      id: 'combo_wok_tofu',
      title: 'Make it a Vegan Wok Combo',
      subtitle: '+ Chili Cucumber Slaw + Yuzu Iced Tea (Save ₹49)',
      includedSideName: 'Chili Cucumber Slaw',
      includedDrinkName: 'Yuzu Mint Iced Tea',
      bundlePriceDeltaPaise: 9_900,
      standaloneTotalPaise: 14_800,
      ingredientKey: null,
    },
  },
  {
    id: 'item_wok_chili_noodles',
    brandId: 'brand_asian',
    categoryId: 'cat_wok_noodles',
    slug: 'sichuan-chili-garlic-hakka-noodles',
    name: 'Sichuan Chili Garlic Hakka Noodles',
    description: 'High-flame wok-tossed noodles with crisp bell peppers, burnt garlic, and Sichuan chili oil.',
    imageUrl: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 25_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG', 'VEGAN'],
    spiceLevel: 'FIERY',
    allergens: ['GLUTEN', 'SOY'],
    macros: { caloriesKcal: 510, proteinGrams: 14, carbsGrams: 76, fatGrams: 16, fiberGrams: 5, servingSizeLabel: '380g Box' },
    prepMinutes: 9,
    ingredientKey: 'hakka_noodles',
    isBestseller: false,
    isLowTicketAddon: false,
    sortOrder: 3,
  },
  {
    id: 'item_wok_dimsum',
    brandId: 'brand_asian',
    categoryId: 'cat_wok_noodles',
    slug: 'steamed-edamame-truffle-dim-sum',
    name: 'Steamed Edamame & Truffle Dim Sum (6 pcs)',
    description: 'Translucent bamboo-steamed dumplings filled with crushed edamame, water chestnut, and truffle oil.',
    imageUrl: 'https://images.unsplash.com/photo-1534422298391-e4f8c172dddb?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 27_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG', 'VEGAN'],
    spiceLevel: 'NONE',
    allergens: ['GLUTEN', 'SOY'],
    macros: { caloriesKcal: 310, proteinGrams: 15, carbsGrams: 42, fatGrams: 9, fiberGrams: 4, servingSizeLabel: '6 pcs Basket' },
    prepMinutes: 10,
    ingredientKey: 'dimsum_basket',
    isBestseller: false,
    isLowTicketAddon: false,
    sortOrder: 4,
  },
  {
    id: 'item_wok_slaw',
    brandId: 'brand_asian',
    categoryId: 'cat_wok_sides',
    slug: 'chili-cucumber-sesame-slaw',
    name: 'House Pickled Chili Cucumber Slaw',
    description: 'Smashed Persian cucumber tossed in rice vinegar, sesame oil, and toasted white sesame.',
    imageUrl: 'https://images.unsplash.com/photo-1540420773420-3366772f4999?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 6_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG', 'VEGAN'],
    spiceLevel: 'MEDIUM',
    allergens: ['SESAME'],
    macros: { caloriesKcal: 80, proteinGrams: 2, carbsGrams: 8, fatGrams: 4, fiberGrams: 2, servingSizeLabel: '140g Cup' },
    prepMinutes: 2,
    ingredientKey: null,
    isBestseller: false,
    isLowTicketAddon: true,
    sortOrder: 5,
  },
  {
    id: 'item_wok_iced_tea',
    brandId: 'brand_asian',
    categoryId: 'cat_wok_sides',
    slug: 'yuzu-mint-iced-tea',
    name: 'Yuzu Mint Iced Tea',
    description: 'Cold-brewed green tea brightened with yuzu citrus and bruised garden mint.',
    imageUrl: 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 7_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG', 'VEGAN'],
    spiceLevel: 'NONE',
    allergens: [],
    macros: { caloriesKcal: 65, proteinGrams: 0, carbsGrams: 16, fatGrams: 0, fiberGrams: 0, servingSizeLabel: '300ml Bottle' },
    prepMinutes: 2,
    ingredientKey: null,
    isBestseller: false,
    isLowTicketAddon: true,
    sortOrder: 6,
  },

  // Sweet Vault
  {
    id: 'item_sweet_brownie_jar',
    brandId: 'brand_desserts',
    categoryId: 'cat_sweet_jars',
    slug: 'molten-belgian-brownie-jar',
    name: 'Molten Belgian Brownie Jar',
    description: 'Fudgy 55% Belgian dark chocolate brownie chunks layered under warm ganache in a sealed glass jar.',
    imageUrl: 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 14_900,
    fssaiMark: 'EGG',
    dietaryTags: ['EGG'],
    spiceLevel: 'NONE',
    allergens: ['DAIRY', 'GLUTEN', 'EGG'],
    macros: { caloriesKcal: 420, proteinGrams: 6, carbsGrams: 52, fatGrams: 21, fiberGrams: 3, servingSizeLabel: '180g Jar' },
    prepMinutes: 4,
    ingredientKey: 'belgian_chocolate',
    isBestseller: true,
    isLowTicketAddon: false,
    sortOrder: 1,
    modifierGroups: [
      {
        id: 'mg_sweet_brownie_top',
        title: 'Indulgence Drizzle',
        selectionType: 'MULTI',
        minSelect: 0,
        maxSelect: 2,
        sortOrder: 1,
        options: [
          { id: 'mo_sweet_nutella', name: 'Warm Hazelnut Praline Drizzle', priceDeltaPaise: 3_500, fssaiMark: 'VEG', ingredientKey: 'hazelnut_drizzle', isDefault: false, sortOrder: 1 },
          { id: 'mo_sweet_vanilla_scoop', name: 'Madagascar Vanilla Scoop', priceDeltaPaise: 4_000, fssaiMark: 'VEG', ingredientKey: null, isDefault: false, sortOrder: 2 },
        ],
      },
    ],
  },
  {
    id: 'item_sweet_gulab_jar',
    brandId: 'brand_desserts',
    categoryId: 'cat_sweet_jars',
    slug: 'saffron-gulab-jamun-cheesecake-jar',
    name: 'Saffron Gulab Jamun Cheesecake Jar',
    description: 'Eggless mascarpone cheesecake mousse layered with warm cardamom gulab jamun and pistachio crumble.',
    imageUrl: 'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 16_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG'],
    spiceLevel: 'NONE',
    allergens: ['DAIRY', 'GLUTEN', 'NUTS'],
    macros: { caloriesKcal: 460, proteinGrams: 8, carbsGrams: 56, fatGrams: 22, fiberGrams: 1, servingSizeLabel: '190g Jar' },
    prepMinutes: 4,
    ingredientKey: 'gulab_jamun',
    isBestseller: true,
    isLowTicketAddon: false,
    sortOrder: 2,
  },
  {
    id: 'item_sweet_biscoff_shake',
    brandId: 'brand_desserts',
    categoryId: 'cat_sweet_shakes',
    slug: 'lotus-biscoff-thick-shake',
    name: 'Lotus Biscoff Thick Shake',
    description: 'Velvety vanilla bean gelato spun thick with caramelized Biscoff spread and crushed speculoos.',
    imageUrl: 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 19_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG'],
    spiceLevel: 'NONE',
    allergens: ['DAIRY', 'GLUTEN'],
    macros: { caloriesKcal: 480, proteinGrams: 9, carbsGrams: 64, fatGrams: 20, fiberGrams: 1, servingSizeLabel: '300ml Glass Bottle' },
    prepMinutes: 4,
    ingredientKey: 'biscoff_cream',
    isBestseller: false,
    isLowTicketAddon: false,
    sortOrder: 3,
  },
  {
    id: 'item_sweet_mango_shake',
    brandId: 'brand_desserts',
    categoryId: 'cat_sweet_shakes',
    slug: 'alphonso-mango-cream-shake',
    name: 'Alphonso Mango Cream Shake',
    description: 'Ratnagiri Alphonso mango pulp blended with fresh cream and chilled milk.',
    imageUrl: 'https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 17_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG'],
    spiceLevel: 'NONE',
    allergens: ['DAIRY'],
    macros: { caloriesKcal: 360, proteinGrams: 7, carbsGrams: 54, fatGrams: 12, fiberGrams: 2, servingSizeLabel: '300ml Glass Bottle' },
    prepMinutes: 4,
    ingredientKey: 'alphonso_pulp',
    isBestseller: false,
    isLowTicketAddon: false,
    sortOrder: 4,
  },
  {
    id: 'item_sweet_choco_bite',
    brandId: 'brand_desserts',
    categoryId: 'cat_sweet_shakes',
    slug: 'belgian-dark-choco-bite',
    name: 'Belgian Dark Choco Bite (2 pcs)',
    description: 'Two bite-sized dark chocolate truffles dusted with Valrhona cocoa.',
    imageUrl: 'https://images.unsplash.com/photo-1548907040-4baa42d10919?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 7_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG'],
    spiceLevel: 'NONE',
    allergens: ['DAIRY'],
    macros: { caloriesKcal: 170, proteinGrams: 2, carbsGrams: 18, fatGrams: 10, fiberGrams: 2, servingSizeLabel: '50g Box' },
    prepMinutes: 2,
    ingredientKey: null,
    isBestseller: false,
    isLowTicketAddon: true,
    sortOrder: 5,
  },
  {
    id: 'item_sweet_jamun_duo',
    brandId: 'brand_desserts',
    categoryId: 'cat_sweet_shakes',
    slug: 'warm-gulab-jamun-duo',
    name: 'Warm Gulab Jamun Duo (2 pcs)',
    description: 'Soft khoya dumplings steeped in saffron-rose syrup, served warm.',
    imageUrl: 'https://images.unsplash.com/photo-1666190092159-3171cf0fbb12?auto=format&fit=crop&w=800&q=80',
    basePricePaise: 8_900,
    fssaiMark: 'VEG',
    dietaryTags: ['VEG'],
    spiceLevel: 'NONE',
    allergens: ['DAIRY', 'GLUTEN'],
    macros: { caloriesKcal: 250, proteinGrams: 4, carbsGrams: 42, fatGrams: 8, fiberGrams: 1, servingSizeLabel: '100g Tub' },
    prepMinutes: 3,
    ingredientKey: 'gulab_jamun',
    isBestseller: false,
    isLowTicketAddon: true,
    sortOrder: 6,
  },
];

/** Populates flagship kitchen pod, 4 virtual brands, 24 dishes, 3 coupons, users, addresses, past order, and wallet ledger idempotently. */
export function seedDatabase(
  db: DbClient,
  otpPepperSecret = 'dev-only-otp-pepper-replace-in-production-32bytes',
): void {
  const now = new Date().toISOString();
  const deliveredAt = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
  const orderCreatedAt = new Date(Date.now() - 3.7 * 3600 * 1000).toISOString();

  db.withTransaction((tx) => {
    // 1. Kitchen Pod
    tx.execute(
      `INSERT OR IGNORE INTO kitchen_pods (
        id, name, legal_entity_name, gstin, fssai_license_number,
        address_line, city, lat, lng, service_radius_km,
        base_prep_minutes, high_load_ticket_threshold, high_load_extra_minutes,
        max_orders_per_slot, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        KITCHEN_ID,
        'KitchenRoof Indiranagar Pod',
        'KitchenRoof Cloud Kitchens Pvt. Ltd.',
        '29AABCK1234F1Z5',
        '11223344556677',
        '100 Feet Road, HAL 2nd Stage, Indiranagar',
        'Bengaluru',
        KITCHEN_LAT,
        KITCHEN_LNG,
        7.0,
        12,
        8,
        6,
        12,
        1,
        now,
      ],
    );

    // 2. Virtual Brands & Station Loads
    for (const brand of SEED_BRANDS) {
      tx.execute(
        `INSERT OR IGNORE INTO virtual_brands (
          id, kitchen_id, slug, name, tagline, cuisine_summary,
          theme_tokens_json, prep_station, logo_url, banner_url,
          is_open, opens_at, rating_avg, rating_count,
          manual_load_delay_minutes, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          brand.id,
          KITCHEN_ID,
          brand.slug,
          brand.name,
          brand.tagline,
          brand.cuisineSummary,
          JSON.stringify(brand.themeTokens),
          brand.prepStation,
          brand.logoUrl,
          brand.bannerUrl,
          1,
          null,
          brand.ratingAvg,
          brand.ratingCount,
          0,
          brand.sortOrder,
          now,
          now,
        ],
      );

      tx.execute(
        `INSERT OR IGNORE INTO kitchen_station_loads (
          kitchen_id, prep_station, manual_extra_minutes, updated_by_user_id, updated_at
        ) VALUES (?, ?, 0, NULL, ?)`,
        [KITCHEN_ID, brand.prepStation, now],
      );
    }

    tx.execute(
      `INSERT OR IGNORE INTO kitchen_station_loads (
        kitchen_id, prep_station, manual_extra_minutes, updated_by_user_id, updated_at
      ) VALUES (?, 'STATION_PACKING', 0, NULL, ?)`,
      [KITCHEN_ID, now],
    );

    // 3. Categories
    for (const cat of SEED_CATEGORIES) {
      tx.execute(
        `INSERT OR IGNORE INTO menu_categories (id, brand_id, name, description, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [cat.id, cat.brandId, cat.name, cat.description, cat.sortOrder],
      );
    }

    // 4. Menu Items, Modifiers, Combos
    for (const item of SEED_ITEMS) {
      tx.execute(
        `INSERT OR IGNORE INTO menu_items (
          id, kitchen_id, brand_id, category_id, slug, name, description, image_url,
          base_price_paise, fssai_mark, dietary_tags_json, spice_level, allergens_json, macros_json,
          prep_minutes, ingredient_key, is_bestseller, is_low_ticket_addon, is_available,
          auto86_reason, auto86_updated_at, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, NULL, ?, ?, ?)`,
        [
          item.id,
          KITCHEN_ID,
          item.brandId,
          item.categoryId,
          item.slug,
          item.name,
          item.description,
          item.imageUrl,
          item.basePricePaise,
          item.fssaiMark,
          JSON.stringify(item.dietaryTags),
          item.spiceLevel,
          JSON.stringify(item.allergens),
          JSON.stringify(item.macros),
          item.prepMinutes,
          item.ingredientKey,
          item.isBestseller ? 1 : 0,
          item.isLowTicketAddon ? 1 : 0,
          item.sortOrder,
          now,
          now,
        ],
      );

      for (const group of item.modifierGroups ?? []) {
        tx.execute(
          `INSERT OR IGNORE INTO modifier_groups (
            id, menu_item_id, title, selection_type, min_select, max_select, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            group.id,
            item.id,
            group.title,
            group.selectionType,
            group.minSelect,
            group.maxSelect,
            group.sortOrder,
          ],
        );

        for (const opt of group.options) {
          tx.execute(
            `INSERT OR IGNORE INTO modifier_options (
              id, group_id, name, price_delta_paise, fssai_mark, ingredient_key,
              is_default, is_available, auto86_reason, auto86_updated_at, sort_order
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL, NULL, ?)`,
            [
              opt.id,
              group.id,
              opt.name,
              opt.priceDeltaPaise,
              opt.fssaiMark,
              opt.ingredientKey,
              opt.isDefault ? 1 : 0,
              opt.sortOrder,
            ],
          );
        }
      }

      if (item.comboOffer) {
        tx.execute(
          `INSERT OR IGNORE INTO combo_offers (
            id, menu_item_id, title, subtitle, included_side_name, included_drink_name,
            bundle_price_delta_paise, standalone_total_paise, ingredient_key,
            is_available, auto86_reason, auto86_updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, NULL)`,
          [
            item.comboOffer.id,
            item.id,
            item.comboOffer.title,
            item.comboOffer.subtitle,
            item.comboOffer.includedSideName,
            item.comboOffer.includedDrinkName,
            item.comboOffer.bundlePriceDeltaPaise,
            item.comboOffer.standaloneTotalPaise,
            item.comboOffer.ingredientKey,
          ],
        );
      }
    }

    // 5. Coupons
    const coupons = [
      {
        id: 'cpn_welcome100',
        code: 'WELCOME100',
        title: 'Flat ₹100 Off',
        description: 'Save ₹100 on orders ₹299 and above across any brand',
        discountType: 'FLAT_PAISE',
        discountValue: 10_000,
        maxDiscountPaise: 10_000,
        minOrderPaise: 29_900,
        minDistinctBrands: 1,
        maxUsesPerUser: 5,
      },
      {
        id: 'cpn_feast20',
        code: 'FEAST20',
        title: '20% Off Up to ₹180',
        description: 'Get 20% off (max ₹180) on orders ₹599 and above',
        discountType: 'PERCENT',
        discountValue: 20,
        maxDiscountPaise: 18_000,
        minOrderPaise: 59_900,
        minDistinctBrands: 1,
        maxUsesPerUser: 20,
      },
      {
        id: 'cpn_combo75',
        code: 'COMBO75',
        title: 'Multi-Brand ₹75 Off',
        description: 'Flat ₹75 off when you order from 2 or more brands (min ₹349)',
        discountType: 'FLAT_PAISE',
        discountValue: 7_500,
        maxDiscountPaise: 7_500,
        minOrderPaise: 34_900,
        minDistinctBrands: 2,
        maxUsesPerUser: 20,
      },
    ];

    for (const c of coupons) {
      tx.execute(
        `INSERT OR IGNORE INTO coupons (
          id, code, title, description, discount_type, discount_value,
          max_discount_paise, min_order_paise, min_distinct_brands,
          valid_from, valid_until, max_uses_per_user, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '2025-01-01T00:00:00.000Z', '2029-12-31T23:59:59.000Z', ?, 1)`,
        [
          c.id,
          c.code,
          c.title,
          c.description,
          c.discountType,
          c.discountValue,
          c.maxDiscountPaise,
          c.minOrderPaise,
          c.minDistinctBrands,
          c.maxUsesPerUser,
        ],
      );
    }

    // 6. Seed Users
    tx.execute(
      `INSERT OR IGNORE INTO users (
        id, phone_e164, name, email, role, assigned_kitchen_id, assigned_prep_station,
        whatsapp_opt_in, push_opt_in, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'CUSTOMER', NULL, NULL, 1, 1, 1, ?, ?)`,
      ['usr_customer_01', '+919876543210', 'Arjun Verma', 'arjun.verma@kitchenroof.in', now, now],
    );

    tx.execute(
      `INSERT OR IGNORE INTO users (
        id, phone_e164, name, email, role, assigned_kitchen_id, assigned_prep_station,
        whatsapp_opt_in, push_opt_in, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'KDS_OPERATOR', ?, NULL, 0, 1, 1, ?, ?)`,
      ['usr_kds_01', '+919900000001', 'Vikram Rao', 'kds.indiranagar@kitchenroof.in', KITCHEN_ID, now, now],
    );

    tx.execute(
      `INSERT OR IGNORE INTO users (
        id, phone_e164, name, email, role, assigned_kitchen_id, assigned_prep_station,
        whatsapp_opt_in, push_opt_in, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'SUPPORT_ADMIN', ?, NULL, 0, 1, 1, ?, ?)`,
      ['usr_support_01', '+919900000002', 'Meera Nair', 'support.lead@kitchenroof.in', KITCHEN_ID, now, now],
    );

    // 7. Seed Addresses for usr_customer_01
    const seedAddresses = [
      {
        id: 'addr_home_01',
        tag: 'HOME',
        label: 'Indiranagar Home',
        flatRoomFloor: 'Flat 302, 3rd Floor',
        buildingHostelName: 'Palm Grove Residency',
        streetLandmark: '12th Main, HAL 2nd Stage',
        pinCode: '560038',
        city: 'Bengaluru',
        lat: 12.9738,
        lng: 77.6382,
        contactlessInstruction: 'Ring bell once and leave on shoe rack',
        isDefault: 1,
      },
      {
        id: 'addr_work_01',
        tag: 'WORK',
        label: 'Koramangala Tech Park',
        flatRoomFloor: 'Tower B, Floor 6',
        buildingHostelName: 'Embassy Tech Hub',
        streetLandmark: '80 Feet Road, Koramangala',
        pinCode: '560034',
        city: 'Bengaluru',
        lat: 12.9352,
        lng: 77.6245,
        contactlessInstruction: 'Hand over at Tower B security desk',
        isDefault: 0,
      },
      {
        id: 'addr_hostel_01',
        tag: 'HOSTEL',
        label: 'Domlur Scholars Hostel',
        flatRoomFloor: 'Block C, Room 402',
        buildingHostelName: 'Scholars Residency',
        streetLandmark: 'Near North Gate, Domlur',
        pinCode: '560071',
        city: 'Bengaluru',
        lat: 12.961,
        lng: 77.6387,
        contactlessInstruction: 'Leave with Hostel Security Guard',
        isDefault: 0,
      },
    ];

    for (const addr of seedAddresses) {
      const distKm = haversineDistanceKm(KITCHEN_LAT, KITCHEN_LNG, addr.lat, addr.lng);
      tx.execute(
        `INSERT OR IGNORE INTO addresses (
          id, user_id, tag, label, flat_room_floor, building_hostel_name, street_landmark,
          pin_code, city, lat, lng, contactless_instruction, distance_km, is_serviceable,
          is_default, created_at, updated_at
        ) VALUES (?, 'usr_customer_01', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          addr.id,
          addr.tag,
          addr.label,
          addr.flatRoomFloor,
          addr.buildingHostelName,
          addr.streetLandmark,
          addr.pinCode,
          addr.city,
          addr.lat,
          addr.lng,
          addr.contactlessInstruction,
          distKm,
          distKm <= 7.0 ? 1 : 0,
          addr.isDefault,
          now,
          now,
        ],
      );
    }

    // 8. Past Delivered Order (within 24h for immediate Reorder, Invoice, and Support tests)
    const homeDist = haversineDistanceKm(KITCHEN_LAT, KITCHEN_LNG, 12.9738, 77.6382);
    const addrSnapshot = {
      id: 'addr_home_01',
      userId: 'usr_customer_01',
      tag: 'HOME',
      label: 'Indiranagar Home',
      flatRoomFloor: 'Flat 302, 3rd Floor',
      buildingHostelName: 'Palm Grove Residency',
      streetLandmark: '12th Main, HAL 2nd Stage',
      pinCode: '560038',
      city: 'Bengaluru',
      lat: 12.9738,
      lng: 77.6382,
      contactlessInstruction: 'Ring bell once and leave on shoe rack',
      distanceKm: homeDist,
      isServiceable: true,
    };

    tx.execute(
      `INSERT OR IGNORE INTO orders (
        id, order_number, kitchen_id, user_id, group_session_id,
        status, payment_method, payment_status, gateway_order_id, gateway_payment_id,
        delivery_timing, slot_id, slot_window_label, slot_start_at, slot_end_at,
        fire_at, cancel_cutoff_at, hold_status, kds_ticket_state,
        food_subtotal_paise, coupon_code, coupon_discount_paise, taxable_food_paise,
        cgst_food_paise, sgst_food_paise, food_gst_paise,
        packaging_fee_paise, cgst_packaging_paise, sgst_packaging_paise, packaging_gst_paise,
        delivery_fee_paise, cgst_delivery_paise, sgst_delivery_paise, delivery_gst_paise,
        wallet_refund_used_paise, wallet_loyalty_used_paise, grand_total_paise,
        address_snapshot_json, contactless_instruction, delivery_otp, delivery_otp_verified_at,
        seal_code, seal_photo_url, seal_notes, sealed_at, sealed_by_operator_id,
        rider_snapshot_json, loyalty_settled_at, estimated_delivery_at, delivered_at,
        cancelled_at, created_at, updated_at
      ) VALUES (
        'ord_seed_delivered_01', 'KR-4710', ?, 'usr_customer_01', NULL,
        'DELIVERED', 'UPI_INTENT', 'CAPTURED', 'order_sbx_seed4710', 'pay_sbx_seed4710',
        'ASAP', NULL, NULL, NULL, NULL,
        NULL, NULL, 'NONE', 'PACKED',
        49800, 'WELCOME100', 10000, 39800,
        995, 995, 1990,
        3000, 270, 270, 540,
        0, 0, 0, 0,
        0, 0, 45330,
        ?, 'Ring bell once and leave on shoe rack', '4710', ?,
        'SEAL-4710', 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=800&q=80',
        'Tamper seal intact', ?, 'usr_kds_01',
        NULL, ?, ?, ?,
        NULL, ?, ?
      )`,
      [
        KITCHEN_ID,
        JSON.stringify(addrSnapshot),
        deliveredAt,
        deliveredAt,
        deliveredAt,
        deliveredAt,
        deliveredAt,
        orderCreatedAt,
        deliveredAt,
      ],
    );

    tx.execute(
      `INSERT OR IGNORE INTO order_brand_groups (
        id, order_id, brand_id, brand_slug, brand_name, brand_accent_hex,
        prep_station, kds_ticket_state, brand_subtotal_paise, station_eta_minutes,
        started_at, ready_at
      ) VALUES (
        'obg_seed_01', 'ord_seed_delivered_01', 'brand_biryani', 'nizam-dum-house',
        'Nizam''s Dum House', '#D97706', 'STATION_DUM_TANDOOR', 'PACKED',
        34900, 14, ?, ?
      )`,
      [orderCreatedAt, deliveredAt],
    );

    tx.execute(
      `INSERT OR IGNORE INTO order_brand_groups (
        id, order_id, brand_id, brand_slug, brand_name, brand_accent_hex,
        prep_station, kds_ticket_state, brand_subtotal_paise, station_eta_minutes,
        started_at, ready_at
      ) VALUES (
        'obg_seed_02', 'ord_seed_delivered_01', 'brand_desserts', 'sweet-vault',
        'Sweet Vault', '#9333EA', 'STATION_COLD_DESSERT', 'PACKED',
        14900, 6, ?, ?
      )`,
      [orderCreatedAt, deliveredAt],
    );

    tx.execute(
      `INSERT OR IGNORE INTO order_items (
        id, order_id, order_brand_group_id, menu_item_id, item_name_snapshot,
        fssai_mark, quantity, selected_modifiers_json, combo_offer_id,
        combo_title_snapshot, unit_price_paise, line_total_paise, special_instructions
      ) VALUES (
        'oi_seed_01', 'ord_seed_delivered_01', 'obg_seed_01', 'item_biryani_chicken',
        'Hyderabadi Chicken Dum Biryani', 'NON_VEG', 1, ?, NULL,
        NULL, 34900, 34900, NULL
      )`,
      [JSON.stringify([{ optionId: 'mo_biryani_chk_single', name: 'Single Handi (450g)', priceDeltaPaise: 0 }])],
    );

    tx.execute(
      `INSERT OR IGNORE INTO order_items (
        id, order_id, order_brand_group_id, menu_item_id, item_name_snapshot,
        fssai_mark, quantity, selected_modifiers_json, combo_offer_id,
        combo_title_snapshot, unit_price_paise, line_total_paise, special_instructions
      ) VALUES (
        'oi_seed_02', 'ord_seed_delivered_01', 'obg_seed_02', 'item_sweet_brownie_jar',
        'Molten Belgian Brownie Jar', 'EGG', 1, '[]', NULL,
        NULL, 14900, 14900, NULL
      )`,
    );

    const historySteps = [
      { id: 'osh_seed_1', from: 'PENDING_PAYMENT', to: 'ORDER_ACCEPTED', role: 'GATEWAY_WEBHOOK', note: 'Payment captured via UPI', offsetMin: -40 },
      { id: 'osh_seed_2', from: 'ORDER_ACCEPTED', to: 'COOKING_AT_STATION', role: 'KDS_OPERATOR', note: 'Stations preparing order', offsetMin: -36 },
      { id: 'osh_seed_3', from: 'COOKING_AT_STATION', to: 'PACKED_AND_SEALED', role: 'KDS_OPERATOR', note: 'Tamper-proof seal #SEAL-4710 applied', offsetMin: -20 },
      { id: 'osh_seed_4', from: 'PACKED_AND_SEALED', to: 'RIDER_PICKED_UP', role: 'KDS_OPERATOR', note: 'Rider picked up bag', offsetMin: -16 },
      { id: 'osh_seed_5', from: 'RIDER_PICKED_UP', to: 'ARRIVING', role: 'KDS_OPERATOR', note: 'Arriving at gate', offsetMin: -4 },
      { id: 'osh_seed_6', from: 'ARRIVING', to: 'DELIVERED', role: 'KDS_OPERATOR', note: '4-digit delivery OTP verified', offsetMin: 0 },
    ];

    for (const h of historySteps) {
      const occurredAt = new Date(Date.parse(deliveredAt) + h.offsetMin * 60 * 1000).toISOString();
      tx.execute(
        `INSERT OR IGNORE INTO order_status_history (
          id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
        ) VALUES (?, 'ord_seed_delivered_01', ?, ?, 'usr_kds_01', ?, ?, NULL, ?)`,
        [h.id, h.from, h.to, h.role, h.note, occurredAt],
      );
    }

    // 9. Seed Wallet Ledger for usr_customer_01 (₹120 Refund Credit + ₹180 Loyalty Coins = ₹300)
    tx.execute(
      `INSERT OR IGNORE INTO wallet_ledger (
        id, user_id, order_id, support_ticket_id, bucket, entry_type,
        delta_paise, balance_after_bucket_paise, idempotency_ref,
        description, expires_at, created_at
      ) VALUES (
        'wl_seed_refund_01', 'usr_customer_01', NULL, NULL, 'REFUND_CREDIT', 'SUPPORT_CREDIT',
        12000, 12000, 'seed:refund:01',
        'Refund Credit • Prior Order Adjustment', NULL, ?
      )`,
      [orderCreatedAt],
    );

    tx.execute(
      `INSERT OR IGNORE INTO wallet_ledger (
        id, user_id, order_id, support_ticket_id, bucket, entry_type,
        delta_paise, balance_after_bucket_paise, idempotency_ref,
        description, expires_at, created_at
      ) VALUES (
        'wl_seed_loyalty_01', 'usr_customer_01', NULL, NULL, 'LOYALTY_COIN', 'EARN',
        16010, 16010, 'seed:loyalty:welcome',
        'Welcome Bonus Kitchen Coins', NULL, ?
      )`,
      [orderCreatedAt],
    );

    tx.execute(
      `INSERT OR IGNORE INTO wallet_ledger (
        id, user_id, order_id, support_ticket_id, bucket, entry_type,
        delta_paise, balance_after_bucket_paise, idempotency_ref,
        description, expires_at, created_at
      ) VALUES (
        'wl_seed_loyalty_02', 'usr_customer_01', 'ord_seed_delivered_01', NULL, 'LOYALTY_COIN', 'EARN',
        1990, 18000, 'loyalty:ord_seed_delivered_01',
        '5% Cashback Coins • Order #KR-4710', NULL, ?
      )`,
      [deliveredAt],
    );

    // 10. System Guest User for External Aggregator & Walk-in WhatsApp/Phone POS Orders
    tx.execute(
      `INSERT OR IGNORE INTO users (
        id, phone_e164, name, email, role, assigned_kitchen_id, assigned_prep_station,
        whatsapp_opt_in, push_opt_in, is_active, created_at, updated_at
      ) VALUES ('usr_pos_guest_01', '+919000000000', 'Multi-Channel Dispatch', NULL, 'CUSTOMER', NULL, NULL, 0, 0, 1, ?, ?)`,
      [now, now],
    );

    // 11. Menu Item Operational Flags (slow_cook, hold_for_rider_arrival crisp items, aggregator SKU maps)
    const skuMappings: Array<{
      id: string;
      slowCook: number;
      holdForRider: number;
      skuMap: Record<string, string>;
    }> = [
      {
        id: 'item_biryani_chicken',
        slowCook: 0,
        holdForRider: 0,
        skuMap: { ZOMATO: 'ZOM_CHICKEN_DUM', SWIGGY: 'SWG_CHICKEN_DUM', ONDC: 'OND_CHICKEN_DUM' },
      },
      {
        id: 'item_biryani_mutton',
        slowCook: 1,
        holdForRider: 0,
        skuMap: { ZOMATO: 'ZOM_MUTTON_DUM', SWIGGY: 'SWG_MUTTON_DUM' },
      },
      {
        id: 'item_burger_truffle',
        slowCook: 0,
        holdForRider: 0,
        skuMap: { ZOMATO: 'ZOM_TRUFFLE_SMASH', SWIGGY: 'SWG_TRUFFLE_SMASH' },
      },
      {
        id: 'item_burger_peri_fries',
        slowCook: 0,
        holdForRider: 1,
        skuMap: { ZOMATO: 'ZOM_PERI_FRIES', SWIGGY: 'SWG_PERI_FRIES' },
      },
      {
        id: 'item_burger_tenders',
        slowCook: 0,
        holdForRider: 1,
        skuMap: { ZOMATO: 'ZOM_TENDERS', SWIGGY: 'SWG_TENDERS' },
      },
      {
        id: 'item_wok_teriyaki_bowl',
        slowCook: 0,
        holdForRider: 0,
        skuMap: { ZOMATO: 'ZOM_TERIYAKI', ONDC: 'OND_TERIYAKI' },
      },
      {
        id: 'item_sweet_brownie_jar',
        slowCook: 0,
        holdForRider: 0,
        skuMap: { ZOMATO: 'ZOM_BROWNIE_JAR', SWIGGY: 'SWG_BROWNIE_JAR' },
      },
      {
        id: 'item_sweet_biscoff_shake',
        slowCook: 0,
        holdForRider: 1,
        skuMap: { ZOMATO: 'ZOM_BISCOFF_SHAKE' },
      },
    ];
    for (const cfg of skuMappings) {
      tx.execute(
        `UPDATE menu_items
         SET slow_cook = ?, hold_for_rider_arrival = ?, aggregator_sku_map_json = ?
         WHERE id = ?`,
        [cfg.slowCook, cfg.holdForRider, JSON.stringify(cfg.skuMap), cfg.id],
      );
    }

    // 12. Raw BOM Ingredients (high stock baseline so normal tests never accidentally Auto-86)
    const bomIngredients = [
      {
        id: 'ing_chicken_dum',
        sku: 'BOM-CHK-001',
        name: 'Marinated Biryani Chicken',
        unit: 'G',
        stock: 50_000_000,
        thresh: 500_000,
        reorder: 5_000_000,
        cost: 32,
        ean: '8901234560011',
        key: 'dum_chicken',
      },
      {
        id: 'ing_basmati_aged',
        sku: 'BOM-RICE-002',
        name: 'Aged Saffron Basmati Rice',
        unit: 'G',
        stock: 80_000_000,
        thresh: 1_000_000,
        reorder: 10_000_000,
        cost: 16,
        ean: '8901234560028',
        key: null,
      },
      {
        id: 'ing_brioche_bun',
        sku: 'BOM-BUN-003',
        name: 'Artisan Brioche Burger Buns',
        unit: 'PCS',
        stock: 500_000,
        thresh: 5_000,
        reorder: 40_000,
        cost: 2800,
        ean: '8901234560035',
        key: 'truffle_burger',
      },
      {
        id: 'ing_fries_cut',
        sku: 'BOM-FRS-004',
        name: 'Crisp Crinkle Fries Cut',
        unit: 'G',
        stock: 40_000_000,
        thresh: 600_000,
        reorder: 4_000_000,
        cost: 18,
        ean: '8901234560042',
        key: 'peri_fries',
      },
      {
        id: 'ing_teriyaki_tofu',
        sku: 'BOM-TOF-005',
        name: 'Firm Organic Tofu & Edamame',
        unit: 'G',
        stock: 25_000_000,
        thresh: 400_000,
        reorder: 3_000_000,
        cost: 38,
        ean: '8901234560059',
        key: 'tofu_edamame',
      },
      {
        id: 'ing_brownie_fudge',
        sku: 'BOM-CHOC-006',
        name: '55% Belgian Couverture Brownie Base',
        unit: 'G',
        stock: 30_000_000,
        thresh: 450_000,
        reorder: 3_500_000,
        cost: 52,
        ean: '8901234560066',
        key: 'brownie_jar',
      },
    ];
    for (const b of bomIngredients) {
      tx.execute(
        `INSERT OR IGNORE INTO bom_ingredients (
          id, kitchen_id, sku_code, name, unit,
          current_stock_milli, auto86_threshold_milli, reorder_level_milli,
          unit_cost_paise_per_unit, barcode_ean, linked_ingredient_key,
          is_auto86_triggered, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [
          b.id,
          KITCHEN_ID,
          b.sku,
          b.name,
          b.unit,
          b.stock,
          b.thresh,
          b.reorder,
          b.cost,
          b.ean,
          b.key,
          now,
          now,
        ],
      );
    }

    // 13. Menu Item Recipe BOM Links
    const recipes = [
      { id: 'rcp_01', itemId: 'item_biryani_chicken', modId: null, ingId: 'ing_chicken_dum', qty: 180_000, loss: 300 },
      { id: 'rcp_02', itemId: 'item_biryani_chicken', modId: null, ingId: 'ing_basmati_aged', qty: 150_000, loss: 200 },
      { id: 'rcp_03', itemId: 'item_biryani_paneer', modId: null, ingId: 'ing_basmati_aged', qty: 150_000, loss: 200 },
      { id: 'rcp_04', itemId: 'item_burger_truffle', modId: null, ingId: 'ing_brioche_bun', qty: 1_000, loss: 0 },
      { id: 'rcp_05', itemId: 'item_burger_peri_fries', modId: null, ingId: 'ing_fries_cut', qty: 180_000, loss: 400 },
      { id: 'rcp_06', itemId: 'item_wok_tofu_bowl', modId: null, ingId: 'ing_teriyaki_tofu', qty: 140_000, loss: 250 },
      { id: 'rcp_07', itemId: 'item_sweet_brownie_jar', modId: null, ingId: 'ing_brownie_fudge', qty: 130_000, loss: 100 },
    ];
    for (const r of recipes) {
      tx.execute(
        `INSERT OR IGNORE INTO menu_item_recipes (
          id, kitchen_id, menu_item_id, modifier_option_id, ingredient_id, quantity_milli, prep_loss_bps, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [r.id, KITCHEN_ID, r.itemId, r.modId, r.ingId, r.qty, r.loss, now],
      );
    }

    // 14. Heated & Ambient Rack Slots (H-1..H-4 Heated, B-1..B-4 Ambient)
    const rackCodes = [
      { code: 'H-1', zone: 'HEATED' },
      { code: 'H-2', zone: 'HEATED' },
      { code: 'H-3', zone: 'HEATED' },
      { code: 'H-4', zone: 'HEATED' },
      { code: 'B-1', zone: 'AMBIENT' },
      { code: 'B-2', zone: 'AMBIENT' },
      { code: 'B-3', zone: 'AMBIENT' },
      { code: 'B-4', zone: 'AMBIENT' },
    ] as const;
    for (const rc of rackCodes) {
      tx.execute(
        `INSERT OR IGNORE INTO rack_slots (
          id, kitchen_id, slot_code, zone_type, occupied_order_id, assigned_by_staff_id, assigned_at, updated_at
        ) VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?)`,
        [`rack_${rc.code.toLowerCase()}`, KITCHEN_ID, rc.code, rc.zone, now],
      );
    }

    // 15. Seed Staff PIN Profiles (LINE_CHEF: 1111, EXPO: 2222, MANAGER: 3333, OWNER: 9999)
    const staffProfiles = [
      { id: 'stf_chef_01', name: 'Chef Arjun', role: 'LINE_CHEF', station: 'STATION_DUM_TANDOOR', pin: '1111' },
      { id: 'stf_expo_01', name: 'Expo Meera', role: 'EXPO', station: 'STATION_PACKING', pin: '2222' },
      { id: 'stf_mgr_01', name: 'Manager Vikram', role: 'MANAGER', station: null, pin: '3333' },
      { id: 'stf_own_01', name: 'Owner Ananya', role: 'OWNER', station: null, pin: '9999' },
    ] as const;
    for (const sp of staffProfiles) {
      const hashed = hashStaffPin(KITCHEN_ID, sp.pin, otpPepperSecret);
      tx.execute(
        `INSERT OR IGNORE INTO kds_staff_pins (
          id, kitchen_id, staff_name, staff_role, assigned_station,
          pin_hash, pin_salt, pin_lookup_hmac, failed_attempts, locked_until, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 1, ?, ?)`,
        [
          sp.id,
          KITCHEN_ID,
          sp.name,
          sp.role,
          sp.station,
          hashed.pinHash,
          hashed.pinSalt,
          hashed.pinLookupHmac,
          now,
          now,
        ],
      );
    }

    // 16. Seed Thermal Printers (80mm LAN TCP 9100 KOT + 58mm BT SPP Seal Sticker + Simulator)
    const printers = [
      {
        id: 'prt_kot_tandoor',
        name: 'Dum & Tandoor 80mm KOT',
        role: 'STATION_KOT',
        station: 'STATION_DUM_TANDOOR',
        transport: 'LAN_TCP_9100',
        ip: '192.168.1.51',
        mac: null,
        width: 80,
        def: 1,
      },
      {
        id: 'prt_kot_grill',
        name: 'Smash & Fryer 80mm KOT',
        role: 'STATION_KOT',
        station: 'STATION_GRILL_FRY',
        transport: 'LAN_TCP_9100',
        ip: '192.168.1.52',
        mac: null,
        width: 80,
        def: 0,
      },
      {
        id: 'prt_expo_sticker',
        name: 'Expo Seal Sticker 58mm BT',
        role: 'EXPO_STICKER',
        station: 'STATION_PACKING',
        transport: 'BT_SPP',
        ip: null,
        mac: '00:11:22:33:44:55',
        width: 58,
        def: 1,
      },
      {
        id: 'prt_backup_sim',
        name: 'Backup LAN / Local Simulator',
        role: 'BACKUP_KOT',
        station: null,
        transport: 'SIMULATOR',
        ip: '127.0.0.1',
        mac: null,
        width: 80,
        def: 0,
      },
    ] as const;
    for (const pr of printers) {
      tx.execute(
        `INSERT OR IGNORE INTO kds_printers (
          id, kitchen_id, name, role, prep_station, transport,
          ip_address, tcp_port, bluetooth_mac, paper_width_mm, is_default, is_enabled,
          last_probe_status, last_probed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 9100, ?, ?, ?, 1, 'UNKNOWN', NULL, ?, ?)`,
        [pr.id, KITCHEN_ID, pr.name, pr.role, pr.station, pr.transport, pr.ip, pr.mac, pr.width, pr.def, now, now],
      );
    }
  });
}
