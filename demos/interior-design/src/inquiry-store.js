const STORAGE_KEY = 'saanjh-studio-inquiries-v1';
const PROJECT_TYPES = new Set(['whole-home', 'single-room', 'renovation', 'consultation']);
const TIMEFRAMES = new Set(['exploring', '0-3-months', '3-6-months', '6-plus-months']);
const BUDGETS = new Set(['under-10-lakh', '10-25-lakh', '25-40-lakh', '40-plus-lakh', 'not-sure']);
const LIMITS = Object.freeze({ name: 100, email: 254, location: 100, projectDetails: 2000 });

export const sampleInquiry = Object.freeze({
  name: 'Sample Homeowner',
  email: 'sample.homeowner@example.test',
  projectType: 'whole-home',
  location: 'Pune (fictional sample)',
  projectDetails: 'FICTIONAL SAMPLE: We are updating a three-bedroom home. We like natural materials and want the rooms to feel connected while keeping their own character.',
  timeframe: '3-6-months',
  budget: '25-40-lakh',
});

function isSampleInquiry(fields) {
  return Object.keys(sampleInquiry).every(key => fields[key] === sampleInquiry[key]);
}

function requiredText(value, field, maxLength) {
  if (typeof value !== 'string') throw new Error(`${field} is required.`);
  const normalized = value.trim();
  if (!normalized) throw new Error(`${field} is required.`);
  if (normalized.length > maxLength) throw new Error(`${field} must be ${maxLength.toLocaleString()} characters or fewer.`);
  return normalized;
}

function optionalChoice(value, field, allowed) {
  if (typeof value !== 'string' || !allowed.has(value)) throw new Error(`Choose a valid ${field.toLowerCase()}.`);
  return value;
}

function normalizeInquiry(input) {
  if (!input || typeof input !== 'object') throw new Error('Enter your project details.');

  const name = requiredText(input.name, 'Name', LIMITS.name);
  const email = requiredText(input.email, 'Email', LIMITS.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');

  return {
    name,
    email,
    projectType: optionalChoice(input.projectType, 'Project type', PROJECT_TYPES),
    location: requiredText(input.location, 'Location', LIMITS.location),
    projectDetails: requiredText(input.projectDetails, 'Project details', LIMITS.projectDetails),
    timeframe: optionalChoice(input.timeframe, 'timeframe', TIMEFRAMES),
    budget: optionalChoice(input.budget, 'budget range', BUDGETS),
  };
}

function isStoredInquiry(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || typeof value.createdAt !== 'string') return false;
  try {
    normalizeInquiry(value);
  } catch {
    return false;
  }
  return isSampleInquiry(value)
    && value.status === 'new'
    && value.followUp?.title === 'Review project inquiry'
    && ['open', 'complete'].includes(value.followUp?.status);
}

export function createInquiryStore(storage = globalThis.localStorage) {
  if (!storage) throw new Error('This demo needs browser storage to keep sample inquiries on this device.');

  function list() {
    let parsed;
    try {
      parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]');
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isStoredInquiry).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  function save(inquiries) {
    storage.setItem(STORAGE_KEY, JSON.stringify(inquiries));
  }

  return Object.freeze({
    list,
    submit(input, now = new Date()) {
      const fields = normalizeInquiry(input);
      if (!isSampleInquiry(fields)) throw new Error('This concept only saves its fixed fictional example. Restore the sample to continue.');
      const inquiry = {
        ...fields,
        id: globalThis.crypto?.randomUUID?.() ?? `demo-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        createdAt: now.toISOString(),
        status: 'new',
        followUp: { title: 'Review project inquiry', status: 'open' },
      };
      save([inquiry, ...list()]);
      return inquiry;
    },
    completeFollowUp(id) {
      const inquiries = list();
      const index = inquiries.findIndex(inquiry => inquiry.id === id);
      if (index < 0) throw new Error('That follow-up task is no longer available.');
      inquiries[index] = { ...inquiries[index], followUp: { ...inquiries[index].followUp, status: 'complete' } };
      save(inquiries);
      return inquiries[index];
    },
    clear() {
      storage.removeItem(STORAGE_KEY);
    },
  });
}

export const inquiryLimits = LIMITS;

