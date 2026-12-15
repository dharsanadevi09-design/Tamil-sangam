import { TN_DISTRICTS, INITIAL_EVENTS, INITIAL_NEWS } from '../data/mockData';
import type { EventItem, NewsItem } from '../types';

const WING_CATEGORY_TAMIL: Record<string, string> = {
  'Youth & Leadership': 'இளைஞர் & தலைமைத்துவம்',
  'Women Empowerment': 'மகளிர் மேம்பாடு',
  'Education': 'கல்வி',
  'Culture': 'கலை & பண்பாடு',
  'Literature': 'இலக்கியம்',
  'Technology': 'தொழில்நுட்பம்',
  'Legal Aid': 'சட்ட உதவி',
  'Healthcare': 'மருத்துவம்',
  'Media': 'ஊடகம்',
  'Commerce': 'வணிகம்',
  'Agriculture': 'வேளாண்மை',
  'Welfare': 'நலப்பணி',
  'Ecology': 'சுற்றுச்சூழல்',
  'Sports': 'விளையாட்டு',
  'Social Charity': 'சமூக தொண்டு',
  'International': 'சர்வதேசம்',
  'History': 'வரலாறு',
  'Research': 'ஆராய்ச்சி',
  'Skill Development': 'திறன் மேம்பாடு',
  'Coastal': 'கடலோரப் பகுதி',
  'Tribal Welfare': 'பழங்குடியினர் நலன்',
  'Volunteers': 'தன்னார்வலர்',
};

const OFFICE_BEARER_TITLE_TAMIL: Record<string, string> = {
  'State Secretary': 'மாநிலச் செயலாளர்',
  'Joint Secretary': 'இணைச் செயலாளர்',
  'State President': 'மாநிலத் தலைவர்',
  'Secretary': 'செயலாளர்',
  'State Convenor': 'மாநில ஒருங்கிணைப்பாளர்',
  'State Coordinator': 'மாநில ஒருங்கிணைப்பாளர்',
  'Chief Advisor': 'தலைமை ஆலோசகர்',
  'State Lead': 'மாநிலத் தலைவர்',
  'Legal Counsel': 'சட்ட ஆலோசகர்',
  'Medical Director': 'மருத்துவ இயக்குநர்',
  'Director of Education': 'கல்வி இயக்குநர்',
  'Chief Editor': 'தலைமை ஆசிரியர்',
  'Commerce Secretary': 'வணிகச் செயலாளர்',
  'Agronomist Coordinator': 'வேளாண் ஒருங்கிணைப்பாளர்',
  'Union Coordinator': 'தொழிற்சங்க ஒருங்கிணைப்பாளர்',
  'Eco Lead': 'சுற்றுச்சூழல் தலைவர்',
  'Sports Secretary': 'விளையாட்டுச் செயலாளர்',
  'Charity Trustee': 'தொண்டு அறங்காவலர்',
  'Global Liaison': 'உலகளாவிய தொடர்பாளர்',
  'Archaeology Advisor': 'தொல்லியல் ஆலோசகர்',
  'Research Head': 'ஆராய்ச்சித் தலைவர்',
  'Skill Mentor': 'திறன் வழிகாட்டி',
  'Coastal Lead': 'கடலோரப் பகுதித் தலைவர்',
  'Tribal Secretary': 'பழங்குடியினர் நலச் செயலாளர்',
  'Volunteers Captain': 'தன்னார்வலர் படைத் தலைவர்',
};

const OFFICE_BEARER_NAME_TAMIL: Record<string, string> = {
  'K. Senthil Kumar': 'கே. செந்தில்குமார்',
  'M. Arun Prasath': 'எம். அருண் பிரசாத்',
  'Dr. S. Kanimozhi': 'முனைவர் ச. கனிமொழி',
  'R. Meenakshi': 'இரா. மீனாட்சி',
  'V. Karthik': 'வி. கார்த்திக்',
  'Kalaichudarmani P. Thangaraj': 'கலைச்சுடர்மணி பி. தங்கராஜ்',
  'Prof. N. Muthusamy': 'பேரா. ந. முத்துசாமி',
  'Er. Sundararajan R.': 'பொறி. சுந்தரராஜன் இரா.',
  'Adv. A. Baskaran': 'வழக்கறிஞர் அ. பாஸ்கரன்',
  'Dr. C. Saravanan MD': 'மரு. சி. சரவணன்',
  'Dr. G. Rajendran': 'முனைவர் கோ. ராஜேந்திரன்',
  'S. Ramanathan': 'ச. இராமநாதன்',
  'T. Velnathan': 'தி. வேல்நாதன்',
  'P. Nallasamy': 'பி. நல்லசாமி',
  'M. Pandian': 'எம். பாண்டியன்',
  'S. Nithya Green': 'ச. நித்யா',
  'Silambam Master K. Durai': 'சிலம்ப ஆசான் கே. துரை',
  'V. Alagappan': 'வி. அழகப்பன்',
  'Dr. Vijay Chidambaram': 'முனைவர் விஜய் சிதம்பரம்',
  'Dr. R. Nagasamy': 'முனைவர் இரா. நாகசாமி',
  'Dr. M. Sivam': 'முனைவர் எம். சிவம்',
  'B. Elango IAS (Retd)': 'பி. இளங்கோ இ.ஆ.ப (ஓய்வு)',
  'J. Crossman': 'ஜே. கிராஸ்மேன்',
  'C. Bomman': 'சி. பொம்மன்',
  'R. Velu': 'ஆர். வேலு',
};

const GALLERY_CATEGORY_TAMIL: Record<string, string> = {
  All: 'அனைத்தும்',
  Culture: 'கலாச்சாரம்',
  Events: 'நிகழ்வுகள்',
  Welfare: 'நலப்பணிகள்',
  Pasarai: 'பாசறை',
  District: 'மாவட்டம்',
};

export function getWingCategoryLabel(category: string, lang: 'en' | 'ta', categoryTamil?: string): string {
  if (lang === 'ta') {
    return categoryTamil || WING_CATEGORY_TAMIL[category] || category;
  }
  return category;
}

export function getOfficeBearerTitle(title: string, lang: 'en' | 'ta', titleTamil?: string): string {
  if (lang === 'ta') {
    return titleTamil || OFFICE_BEARER_TITLE_TAMIL[title] || title;
  }
  return title;
}

export function getOfficeBearerName(name: string, lang: 'en' | 'ta', nameTamil?: string): string {
  if (lang === 'ta') {
    return nameTamil || OFFICE_BEARER_NAME_TAMIL[name] || name;
  }
  return name;
}

export function getGalleryCategoryLabel(category: string, lang: 'en' | 'ta'): string {
  if (lang === 'ta') {
    return GALLERY_CATEGORY_TAMIL[category] || category;
  }
  return category;
}

export function getDistrictLabel(districtName: string, lang: 'en' | 'ta'): string {
  if (lang === 'ta') {
    const found = TN_DISTRICTS.find(d => d.name.toLowerCase() === districtName.toLowerCase());
    return found ? found.nameTamil : districtName;
  }
  return districtName;
}

export function getEventText(evt: EventItem, field: 'title' | 'description' | 'venue', lang: 'en' | 'ta'): string {
  const fallback = INITIAL_EVENTS.find(e => e.id === evt.id);
  if (lang === 'ta') {
    if (field === 'title') return evt.titleTamil || fallback?.titleTamil || evt.title;
    if (field === 'description') return evt.descriptionTamil || fallback?.descriptionTamil || evt.description;
    if (field === 'venue') return evt.venueTamil || fallback?.venueTamil || evt.venue;
  }
  return evt[field];
}

export function getNewsText(item: NewsItem, field: 'title' | 'summary' | 'content', lang: 'en' | 'ta'): string {
  const fallback = INITIAL_NEWS.find(n => n.id === item.id);
  if (lang === 'ta') {
    if (field === 'title') return item.titleTamil || fallback?.titleTamil || item.title;
    if (field === 'summary') return item.summaryTamil || fallback?.summaryTamil || item.summary;
    if (field === 'content') return item.contentTamil || fallback?.contentTamil || item.content;
  }
  return item[field];
}
