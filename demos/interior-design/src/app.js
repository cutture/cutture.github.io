import { createInquiryStore, sampleInquiry } from './inquiry-store.js';

const projectLabels = Object.freeze({
  'whole-home': 'Whole home',
  'single-room': 'One or two rooms',
  renovation: 'Renovation',
  consultation: 'Design consultation',
});

const form = document.querySelector('#inquiry-form');
const success = document.querySelector('#form-success');
const error = document.querySelector('#form-error');
const list = document.querySelector('#inquiry-list');
const empty = document.querySelector('#inbox-empty');
const count = document.querySelector('#inquiry-count');
const status = document.querySelector('#year');

if (status) status.textContent = String(new Date().getFullYear());

let store;
try {
  store = createInquiryStore(window.localStorage);
  form.hidden = false;
  restoreSampleInquiry();
  renderInbox();
} catch {
  const notice = document.createElement('p');
  notice.className = 'noscript-note';
  notice.setAttribute('role', 'status');
  notice.textContent = 'Browser storage is unavailable, so this concept form cannot save an inquiry on this device.';
  form.replaceWith(notice);
}

form?.addEventListener('submit', event => {
  event.preventDefault();
  error.hidden = true;
  error.textContent = '';

  try {
    store.submit(readSampleInquiry());
    form.hidden = true;
    success.hidden = false;
    success.focus();
    renderInbox();
  } catch (reason) {
    error.textContent = reason instanceof Error ? reason.message : 'Your inquiry could not be saved. Please try again.';
    error.hidden = false;
    error.focus();
  }
});

document.querySelector('#load-sample')?.addEventListener('click', () => {
  restoreSampleInquiry();
  error.hidden = true;
  form.querySelector('#name').focus();
});

document.querySelector('#new-inquiry')?.addEventListener('click', () => {
  success.hidden = true;
  form.hidden = false;
  restoreSampleInquiry();
  form.querySelector('#name').focus();
});

document.querySelector('#clear-inquiries')?.addEventListener('click', () => {
  if (!store || !window.confirm('Clear all fictional inquiry data saved in this browser?')) return;
  store.clear();
  renderInbox();
});

function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function restoreSampleInquiry() {
  for (const [field, value] of Object.entries(sampleInquiry)) {
    const input = form.elements.namedItem(field);
    if (input) input.value = value;
  }
}

function readSampleInquiry() {
  return Object.fromEntries(Object.keys(sampleInquiry).map(field => [field, form.elements.namedItem(field).value]));
}

function renderInbox() {
  if (!store || !list || !empty || !count) return;
  const inquiries = store.list();
  const openFollowUps = inquiries.filter(item => item.followUp.status === 'open').length;
  list.replaceChildren();
  empty.hidden = inquiries.length > 0;
  count.textContent = inquiries.length === 1
    ? `1 inquiry · ${openFollowUps === 1 ? '1 open follow-up' : 'all follow-ups complete'}`
    : `${inquiries.length} inquiries · ${openFollowUps} open follow-ups`;

  for (const inquiry of inquiries) list.append(createInquiryCard(inquiry));
}

function createInquiryCard(inquiry) {
  const card = makeElement('article', 'inquiry-card');
  const header = makeElement('div', 'inquiry-card__top');
  const heading = makeElement('h3', '', inquiry.name);
  const date = makeElement('time', 'inquiry-card__date', formatDate(inquiry.createdAt));
  date.dateTime = inquiry.createdAt;
  header.append(heading, date);

  const type = makeElement('span', 'inquiry-card__type', projectLabels[inquiry.projectType] ?? 'Project inquiry');
  const email = makeElement('span', 'inquiry-card__email', inquiry.email);
  const location = makeElement('span', 'inquiry-card__location', inquiry.location);
  const details = makeElement('p', 'inquiry-card__details', inquiry.projectDetails);

  const followUp = makeElement('div', 'follow-up');
  const copy = makeElement('div', 'follow-up__copy');
  copy.append(
    makeElement('strong', '', inquiry.followUp.title),
    makeElement('span', '', inquiry.followUp.status === 'open' ? 'Next step · Owner review' : 'Complete · Owner reviewed'),
  );
  const button = makeElement('button', 'follow-up__button', inquiry.followUp.status === 'open' ? 'Mark done' : 'Completed');
  button.type = 'button';
  button.disabled = inquiry.followUp.status === 'complete';
  button.setAttribute('aria-label', `${button.textContent}: ${inquiry.followUp.title} for ${inquiry.name}`);
  button.addEventListener('click', () => {
    try {
      store.completeFollowUp(inquiry.id);
      renderInbox();
    } catch {
      count.textContent = 'This follow-up is no longer available. Refresh the page to update the inbox.';
    }
  });
  followUp.append(copy, button);
  card.append(header, type, email, location, details, followUp);
  return card;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Sample inquiry';
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

