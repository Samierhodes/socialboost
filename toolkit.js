(function () {
  'use strict';
  const el = id => document.getElementById(id);
  const fields = ['business-name','city','category','contact','description','campaign-name','budget','days','offer'];
  const channels = () => Array.from(document.querySelectorAll('input[name="channel"]:checked'), input => input.value);
  const money = n => new Intl.NumberFormat('en-NG', {style:'currency',currency:'NGN',maximumFractionDigits:2,minimumFractionDigits:0}).format(n);
  const colors = ['#315e46','#78905d','#c78b4d','#789ca0'];
  const value = id => el(id).value.trim();
  function data() {
    return Object.fromEntries(fields.map(id => [id, value(id)]));
  }
  function splitBudget(budget, count) {
    if (!count || !Number.isFinite(budget) || budget < 0) return [];
    const cents = Math.round(budget * 100), base = Math.floor(cents / count), remainder = cents % count;
    return Array.from({length:count}, (_, i) => (base + (i < remainder ? 1 : 0)) / 100);
  }
  function message(d) {
    const name = d['business-name'] || 'Our business';
    const offer = d.offer || d.description || '';
    if (!offer) return '';
    return name + (d.city ? ' in ' + d.city : '') + ' — ' + offer +
      (d.contact ? '\nContact us: ' + d.contact : '');
  }
  function render() {
    const d = data(), selected = channels();
    const name = d['business-name'] || 'Your business';
    el('preview-name').textContent = name;
    el('initials').textContent = name.split(/\s+/).slice(0,2).map(s=>s[0] || '').join('').toUpperCase();
    el('preview-meta').textContent = [d.category || 'Category', d.city || 'City'].join(' · ');
    el('preview-description').textContent = d.description || 'Your business description will appear here.';
    el('preview-contact').textContent = d.contact;
    const budget = Number(d.budget), days = Number(d.days);
    el('daily').textContent = money(budget >= 0 && days > 0 && Number.isFinite(budget / days) ? budget / days : 0);
    el('channel-count').textContent = String(selected.length);
    const amounts = splitBudget(budget, selected.length);
    el('bar').replaceChildren();
    el('allocations').replaceChildren();
    selected.forEach((channel,i) => {
      const color = colors[i % colors.length];
      const segment = document.createElement('span');
      segment.style.background = color;
      segment.style.width = (100 / selected.length) + '%';
      el('bar').append(segment);
      const row = document.createElement('div'); row.className = 'allocation';
      const label = document.createElement('span');
      const dot = document.createElement('i'); dot.className = 'swatch'; dot.style.background = color;
      label.append(dot, document.createTextNode(channel));
      const amount = document.createElement('strong'); amount.textContent = money(amounts[i] || 0);
      row.append(label,amount); el('allocations').append(row);
    });
    el('copy-preview').textContent = message(d) || 'Add your business name and offer to generate a draft.';
  }
  function download(filename, content) {
    const url = URL.createObjectURL(new Blob([content], {type:'text/plain;charset=utf-8'}));
    const link = document.createElement('a'); link.href = url; link.download = filename;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  document.querySelectorAll('input,select,textarea').forEach(input => {
    input.addEventListener('input', render);
    input.addEventListener('change', render);
  });
  el('profile-form').addEventListener('submit', event => {event.preventDefault();render()});
  el('campaign-form').addEventListener('submit', event => {event.preventDefault();render()});
  el('export-profile').addEventListener('click', () => {
    if (!el('profile-form').reportValidity()) return;
    const d = data();
    download('socialboost-business-profile.txt', [
      'SOCIALBOOST BUSINESS PROFILE',d['business-name'],d.category + ' · ' + d.city,
      '',d.description,'',d.contact ? 'Contact: ' + d.contact : ''
    ].join('\n'));
  });
  el('export-plan').addEventListener('click', () => {
    if (!el('campaign-form').reportValidity()) return;
    const d = data(), selected = channels();
    if (!selected.length) {el('copy-status').textContent = 'Choose at least one campaign channel.';return}
    const amounts = splitBudget(Number(d.budget),selected.length);
    download('socialboost-campaign-plan.txt', [
      'SOCIALBOOST CAMPAIGN PLAN',d['campaign-name'],'Business: ' + (d['business-name'] || 'Unspecified'),
      'Total budget: ' + money(Number(d.budget)), 'Duration: ' + d.days + ' days',
      'Daily budget: ' + money(Number(d.budget) / Number(d.days)), '', 'Channel allocation',
      ...selected.map((c,i)=>c + ': ' + money(amounts[i])), '', 'Draft message',message(d)
    ].join('\n'));
  });
  el('copy-message').addEventListener('click', async () => {
    const draft = message(data());
    if (!draft) {el('copy-status').textContent = 'Add an offer or description first.';return}
    try {await navigator.clipboard.writeText(draft);el('copy-status').textContent = 'Message copied.'}
    catch {el('copy-status').textContent = 'Copy is unavailable here. Select the draft text above to copy it.'}
  });
  const storageKey = 'socialboost-business-toolkit-v1';
  el('save-draft').addEventListener('click', () => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({fields:data(),channels:channels()}));
      el('save-status').textContent = 'Draft saved on this device.';
    } catch {el('save-status').textContent = 'This browser could not save the draft.'}
  });
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (stored && stored.fields) {
      fields.forEach(id => {if (typeof stored.fields[id] === 'string') el(id).value = stored.fields[id]});
      if (Array.isArray(stored.channels)) document.querySelectorAll('input[name="channel"]').forEach(input => {input.checked = stored.channels.includes(input.value)});
      el('save-status').textContent = 'Saved draft restored from this device.';
    }
  } catch {}
  render();
})();
