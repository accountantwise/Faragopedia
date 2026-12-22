import {
  type LucideIcon, Clapperboard, Building2, UserRound, CalendarDays, Factory, Briefcase,
  UsersRound, Send, FileText, Newspaper, History, Handshake, Network, Swords, Quote,
  CalendarClock, MapPin, Camera, ListChecks, Target, Lightbulb, StickyNote, Link2,
  MessageSquareText, Sparkles, Megaphone,
} from 'lucide-react';

// Icons that make a page's kind and its sections recognisable at a glance
// (stand-ins until pages can carry their own photo or logo).

/** The page's kind, from its folder. Folders are user-defined, so match loosely. */
export function typeIcon(folder: string): LucideIcon {
  const f = folder.toLowerCase();
  if (/callsheet|shoot|production/.test(f)) return Clapperboard;
  if (/compan|client|prospect|agenc|brand/.test(f)) return Building2;
  if (/contact|people|person|photographer|talent|crew/.test(f)) return UserRound;
  if (/event|show/.test(f)) return CalendarDays;
  if (/industr|sector/.test(f)) return Factory;
  if (/job|project/.test(f)) return Briefcase;
  if (/meeting/.test(f)) return UsersRound;
  if (/outreach|campaign|email/.test(f)) return Send;
  return FileText;
}

// First match wins, so the more specific patterns come first.
const SECTION_ICONS: [RegExp, LucideIcon][] = [
  [/news|social|press/i, Newspaper],
  [/meeting/i, UsersRound],
  [/interaction|history|timeline/i, History],
  [/competitor/i, Swords],
  [/quote|preference/i, Quote],
  [/industr|adjacent/i, Factory],
  [/compan/i, Building2],
  [/contact|people|crew|attendance/i, UserRound],
  [/shoot day|schedule|season|event/i, CalendarClock],
  [/location|venue/i, MapPin],
  [/post-production|photo/i, Camera],
  [/next step|follow-up|action|outcome|deliverable/i, ListChecks],
  [/opportunit|request/i, Target],
  [/learning|intelligence|insight/i, Lightbulb],
  [/note/i, StickyNote],
  [/source|link/i, Link2],
  [/outreach|message|approach|repl/i, MessageSquareText],
  [/connection/i, Network],
  [/relationship/i, Handshake],
  [/campaign/i, Megaphone],
  [/overview|summary|about/i, Sparkles],
];

/** An icon for a section heading, or null to show the heading alone. */
export function sectionIcon(heading: string): LucideIcon | null {
  for (const [re, icon] of SECTION_ICONS) if (re.test(heading)) return icon;
  return null;
}

/** Where a field value should link to, or null for plain text. */
export function fieldLink(field: string, value: string): string | null {
  const v = value.trim();
  if (!v || /\s/.test(v)) return null;
  if (/^https?:\/\/[^\s]+\.[^\s]+/i.test(v)) return v;
  if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) return `mailto:${v}`;
  const key = field.toLowerCase();
  if (key.includes('instagram')) {
    const handle = v.replace(/^@/, '').replace(/^(www\.)?instagram\.com\//i, '');
    return /^[\w.]+\/?$/.test(handle) ? `https://www.instagram.com/${handle.replace(/\/$/, '')}` : null;
  }
  // Bare domains: www.example.com, linkedin.com/in/someone, example.co.uk
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(v)) return `https://${v}`;
  return null;
}
