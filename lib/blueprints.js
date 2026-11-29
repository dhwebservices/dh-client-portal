// What each client can edit on their website, and the rules every save is
// checked against. The client site turns the saved content into HTML itself
// (see the site kit in that site's repo), so this file is only about editing.
//
// A blueprint is plain data so the API can send it to the editor as it is.
//   sections:    the editor's pages; each owns some collections. Roles with
//                limited access are given section keys.
//   collections: list (many items, each with an id) or single (one record).
//   fields:      [key, label, type, options]. Types: text, long, date, time,
//                url, photo, logo, bool, pick.
//   summary:     how a list item shows in the list: a title field, meta fields
//                and an optional tag shown when a bool field is on.

const COLOURS = [['purple', 'Purple'], ['pink', 'Pink'], ['yellow', 'Yellow'], ['ink', 'Dark']]

export const BLUEPRINTS = {
  rctpride: {
    name: 'RCT Pride',
    // The client area takes on their brand: images come from their own site.
    theme: {
      key: 'rctpride',
      logo: '/assets/img/logo.png',
      photo: '/assets/img/dancer.jpg',
      title: 'Website admin',
      strap: "Update What's on, Pride day, sponsors and news. Changes show on the website straight away.",
    },
    forms: { contact: 'Messages', parade: 'Parade', trader: 'Traders', volunteer: 'Volunteers', sponsor: 'Sponsors' },
    sections: [
      { key: 'whatson', title: "What's on", view: '/whats-on', intro: "Events, regular meet-ups and the special event tiles on the What's on page.", collections: ['events', 'monthly', 'specials'] },
      { key: 'news', title: 'News', view: '/news', intro: 'Posts on the News page, newest first.', collections: ['posts'] },
      { key: 'prideday', title: 'Pride day', view: '/pride-day', intro: 'Everything on the Pride day page.', collections: ['pride', 'acts', 'forms'] },
      { key: 'sponsors', title: 'Sponsors', view: '/sponsors', intro: 'Packages on the Sponsors page, and the sponsor logos on the home and Sponsors pages.', collections: ['packages', 'sponsors'] },
    ],
    collections: {
      events: {
        title: 'Events', list: true, max: 60, addLabel: 'Add an event', split: 'date', sort: 'date-asc', blank: { date: 'today' },
        intro: 'The next four show on the home page too, unless you tick "Show on the home page" on the ones you want there.',
        fields: [
          ['title', 'Event name', 'text', { max: 80, required: true, wide: true }],
          ['date', 'Date', 'date', { required: true }],
          ['time', 'Starts', 'time'],
          ['venue', 'Where', 'text', { max: 60, placeholder: 'Clwb y Bont' }],
          ['link', 'Tickets or Facebook event link (optional)', 'url', { placeholder: 'https://' }],
          ['desc', "What's happening (optional)", 'long', { max: 600 }],
          ['photo', 'Photo (optional)', 'photo'],
          ['home', 'Show on the home page', 'bool'],
        ],
        summary: { title: 'title', date: 'date', meta: ['time', 'venue'], tag: ['home', 'Home page'], photo: 'photo' },
      },
      monthly: {
        title: 'Every month', list: true, max: 20, addLabel: 'Add a regular', sortable: true,
        intro: 'The regular meet-ups listed under "Every month" on What\'s on.',
        fields: [
          ['when', 'When', 'text', { max: 40, required: true, placeholder: 'Last Friday' }],
          ['where', 'Where', 'text', { max: 40, placeholder: 'Clwb y Bont' }],
          ['title', 'What it is', 'long', { max: 220, required: true }],
        ],
        summary: { title: 'when', meta: ['title'], tagField: 'where' },
      },
      specials: {
        title: 'Special events', list: true, max: 12, addLabel: 'Add a special event', sortable: true,
        intro: "The big coloured tiles at the bottom of What's on: Winter Pride, Treorchy Pride and so on.",
        fields: [
          ['title', 'Name', 'text', { max: 60, required: true }],
          ['colour', "Colour (if there's no photo)", 'pick', { options: COLOURS }],
          ['sub', 'Short description', 'long', { max: 200 }],
          ['link', 'Link (optional)', 'url', { placeholder: 'https:// or /pride-day' }],
          ['photo', 'Photo (optional)', 'photo'],
        ],
        summary: { title: 'title', meta: ['sub'], photo: 'photo' },
      },
      posts: {
        title: 'Posts', list: true, max: 100, addLabel: 'Write a post', sort: 'date-desc', blank: { date: 'today' },
        fields: [
          ['title', 'Headline', 'text', { max: 100, required: true, wide: true }],
          ['date', 'Date', 'date', { required: true }],
          ['link', 'Link (optional)', 'url', { placeholder: 'https://' }],
          ['body', 'The post', 'long', { max: 3000, hint: 'Leave a blank line between paragraphs.' }],
          ['photo', 'Photo (optional)', 'photo'],
        ],
        summary: { title: 'title', date: 'date', meta: [], photo: 'photo' },
      },
      pride: {
        title: 'The day', list: false,
        defaults: { name: 'RCT Pride 27', venue: 'Ynysangharad Park, Pontypridd', parade_time: '11am', open_time: '12pm' },
        fields: [
          ['name', 'Name', 'text', { max: 40, required: true }],
          ['date', 'Date (leave empty for "Date coming soon")', 'date'],
          ['venue', 'Where', 'text', { max: 60, required: true, wide: true }],
          ['parade_time', 'Parade sets off', 'text', { max: 12, placeholder: '11am' }],
          ['open_time', 'Main event opens', 'text', { max: 12, placeholder: '12pm' }],
        ],
      },
      acts: {
        title: 'Line-up', list: true, max: 60, addLabel: 'Add an act', sortable: true,
        intro: "Leave this empty and the page shows last year's line-up as a look back. Add acts and a new line-up appears above it.",
        fields: [
          ['name', 'Act', 'text', { max: 60, required: true }],
          ['role', 'Billing', 'pick', { required: true, options: [['headliner', 'Headliner'], ['main', 'Main stage'], ['local', 'Local / Welsh-language'], ['host', 'Host']] }],
        ],
        summary: { title: 'name', tagPick: 'role' },
      },
      forms: {
        title: 'Sign-ups', list: false,
        intro: 'Close a form and the website says sign-ups are closed instead of showing it. A closing date closes it automatically after that day.',
        defaults: { parade_open: true, trader_open: true, volunteer_open: true },
        fields: [
          ['parade_open', 'Parade sign-up open', 'bool'], ['parade_closes', 'Parade closes (optional)', 'date'],
          ['trader_open', 'Market and street food traders open', 'bool'], ['trader_closes', 'Traders close (optional)', 'date'],
          ['volunteer_open', 'Volunteer sign-up open', 'bool'], ['volunteer_closes', 'Volunteers close (optional)', 'date'],
        ],
      },
      packages: {
        title: 'Sponsorship packages', list: true, max: 8, addLabel: 'Add a package', sortable: true,
        intro: 'Until you add one, the page shows placeholder packages.',
        fields: [
          ['name', 'Package name', 'text', { max: 60, required: true }],
          ['colour', 'Colour', 'pick', { options: [['pink', 'Pink'], ['yellow', 'Yellow'], ['purple', 'Purple'], ['ink', 'Dark']] }],
          ['details', "What's included and the price", 'long', { max: 600 }],
        ],
        summary: { title: 'name', meta: ['details'] },
      },
      sponsors: {
        title: 'Sponsors and funders', list: true, max: 40, addLabel: 'Add a sponsor', sortable: true,
        intro: 'Upload each logo on a white or transparent background. Until you add one, the site shows the 2026 funders image.',
        fields: [
          ['name', 'Name', 'text', { max: 80, required: true }],
          ['link', 'Their website (optional)', 'url', { placeholder: 'https://' }],
          ['logo', 'Logo', 'logo'],
        ],
        summary: { title: 'name', meta: ['link'], photo: 'logo' },
      },
    },
  },
}

// Uploaded photos are <32 hex>.<ext>; a site's own images are /assets/img/<name>.
const PHOTO = /^([0-9a-f]{32}\.(jpg|png|webp)|\/assets\/img\/[a-z0-9-]+\.(jpg|jpeg|png|webp))$/
const ID = /^[0-9a-f]{12}$/
const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('')

function cleanOne(fields, item, where) {
  const out = {}
  for (const [k, label, type, o = {}] of fields) {
    let v = item?.[k]
    if (type === 'bool') { out[k] = v === true; continue }
    v = v == null ? '' : String(v).trim()
    if (!v) {
      if (o.required) return { error: `${where}: fill in "${label}".` }
      out[k] = ''
      continue
    }
    if ((type === 'text' || type === 'long') && v.length > o.max) return { error: `${where}: "${label}" is too long (${o.max} characters at most).` }
    if (type === 'text' && /[\r\n]/.test(v)) v = v.replace(/\s+/g, ' ')
    if (type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v)))) return { error: `${where}: the date doesn't look right.` }
    if (type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return { error: `${where}: the time doesn't look right.` }
    if (type === 'url' && !(/^https:\/\/[^\s"<>]+$/.test(v) || /^\/[a-z0-9\-/#]*$/.test(v))) return { error: `${where}: links must start with https:// (or / for a page on this site).` }
    if ((type === 'photo' || type === 'logo') && !PHOTO.test(v)) return { error: `${where}: that photo didn't upload properly. Try it again.` }
    if (type === 'pick' && !o.options.some(([value]) => value === v)) return { error: `${where}: pick one of the options for "${label}".` }
    out[k] = v
  }
  return { item: out }
}

// Returns { value } ready to store, or { error } to show in the editor.
export function validate(bp, name, value) {
  const c = bp?.collections[name]
  if (!c) return { error: 'Unknown section.' }
  if (!c.list) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Bad request.' }
    const r = cleanOne(c.fields, value, c.title)
    return r.error ? r : { value: r.item }
  }
  if (!Array.isArray(value)) return { error: 'Bad request.' }
  if (value.length > c.max) return { error: `${c.title}: ${c.max} at most.` }
  const out = []
  const seen = new Set()
  for (let i = 0; i < value.length; i++) {
    const r = cleanOne(c.fields, value[i], `${c.title} ${i + 1}`)
    if (r.error) return r
    let id = ID.test(String(value[i]?.id || '')) ? value[i].id : newId()
    if (seen.has(id)) id = newId()
    seen.add(id)
    out.push({ id, ...r.item })
  }
  if (c.sort === 'date-asc') out.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''))
  if (c.sort === 'date-desc') out.sort((a, b) => b.date.localeCompare(a.date))
  return { value: out }
}

// Which collections a section key owns, for permission checks.
export const sectionOf = (bp, coll) => bp.sections.find((s) => s.collections.includes(coll))?.key
