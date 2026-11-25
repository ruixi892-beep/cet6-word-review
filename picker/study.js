(() => {
  'use strict';

  const DAY = 86_400_000;
  const MINUTE = 60_000;
  const spellings = window.CET_FORMS || {};
  const dictionary = window.CET_LEXICON || {};
  const owns = (object, key) => Object.hasOwn(object, key);

  function normalize(value) {
    return value.trim().toLowerCase().replace(/[‘’]/g, "'").replace(/[‐‑–]/g, '-');
  }

  function lookup(value) {
    const surface = normalize(value);
    const direct = [surface, surface.replace(/'s$/, ''), surface.replace(/'$/, '')];
    const base = direct.find(x => owns(dictionary, x) || owns(spellings, x));
    const word = base && owns(spellings, base) ? spellings[base] : base || surface;
    const info = [base, word].map(key => owns(dictionary, key) ? dictionary[key] : null);
    const definition = info[1]?.[1] || info[0]?.[1] || '';
    const phonetic = info[1]?.[0] || info[0]?.[0] || '';
    const variantDefinition = base !== word && info[0]?.[1] !== definition ? info[0]?.[1] || '' : '';
    return {word, definition, phonetic, variantDefinition};
  }

  function schedule(card, rating, now = Date.now()) {
    const old = card.interval || 0;
    const streak = rating === 'again' ? 0 : rating === 'known' ? (card.streak || 0) + 1 : card.streak || 0;
    const intervals = {again: 0, hard: old >= 1 ? Math.max(1, Math.round(old * 1.25)) : .5,
      known: old >= 1 ? Math.max(3, Math.round(old * 2.25)) : 1};
    const interval = Math.min(365, intervals[rating]);
    return {...card, interval, streak, due: now + (interval ? interval * DAY : 10 * MINUTE),
      updated: now, times: (card.times || 0) + 1,
      lapses: (card.lapses || 0) + Number(rating === 'again')};
  }

  function bucket(card, now = Date.now()) {
    if (!card.times) return 'new';
    if (card.due <= now) return 'due';
    return card.interval >= 14 && card.streak >= 3 ? 'mastered' : 'learning';
  }

  function queue(cards, now = Date.now()) {
    const due = cards.filter(card => bucket(card, now) === 'due').sort((a, b) => a.due - b.due);
    const fresh = cards.filter(card => !card.times).sort((a, b) => a.created - b.created);
    return [...due, ...fresh].slice(0, 20).map(card => card.word);
  }

  window.Study = {DAY, normalize, lookup, schedule, bucket, queue};
})();
