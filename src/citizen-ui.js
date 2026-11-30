// Citizen UI: the approach prompt, the talk and orders sheet, the Orders button and the Lamp of Dharma chip. DOM only; every rule lives in src/citizens.js.
// Sheet: a bottom sheet with big (48 px) choices in a two-column grid. Keys: N talks to the nearest person, O opens orders, 1..9 pick a choice, Esc or Close leaves,
// Tab stays inside the sheet. The world is paused by the game while the sheet is open (WCAG 2.2.1). Names are plain text; mood and trust are words, never colour alone.
const MOOD_WORD = { calm: 'Calm', warm: 'Warm', wary: 'Wary', scared: 'Scared', angry: 'Angry' };

export function createCitizenUi(doc, { onTalk, onOrders, onChoose, onClose } = {}) {
  const $ = (id) => doc.getElementById(id);
  const el = { prompt: $('cit-prompt'), promptText: $('cit-prompt-text'), crew: $('crew-btn'), crewCount: $('crew-count'), dharma: $('dharma'), dharmaText: $('dharma-text'),
    sheet: $('citizen-sheet'), title: $('cs-title'), sub: $('cs-sub'), line: $('cs-line'), choices: $('cs-choices'), close: $('cs-close') };
  let open = false; let model = null; let promptKey = ''; let crewKey = ''; let dharmaKey = ''; let buttons = [];
  const live = () => !!(el.sheet && el.prompt);

  function render(m) {
    model = m;
    el.title.textContent = m.title; el.sub.textContent = m.sub || ''; el.line.textContent = m.line || '';
    buttons = (m.choices || []).map((c, i) => {
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'cs-choice'; b.dataset.index = String(i);
      b.setAttribute('aria-label', c.aria || c.label); if (c.pressed != null) b.setAttribute('aria-pressed', String(!!c.pressed));
      const k = doc.createElement('span'); k.className = 'cs-key'; k.setAttribute('aria-hidden', 'true'); k.textContent = String(i + 1);
      const t = doc.createElement('span'); t.className = 'cs-label'; t.textContent = c.label; b.append(k, t);
      b.addEventListener('click', () => choose(i));
      return b;
    });
    el.choices.replaceChildren(...buttons);
    el.choices.dataset.count = String(buttons.length);
  }
  function choose(i) { const c = model?.choices?.[i]; if (c) onChoose?.(c, model); }
  function show(m) {
    if (!live()) return; open = true; render(m); el.sheet.hidden = false;
    (buttons[0] || el.close).focus();
  }
  function hide(focusId = 'pause-btn') { if (!open) return; open = false; model = null; promptKey = ''; if (el.sheet) el.sheet.hidden = true; $(focusId)?.focus?.(); }

  if (live()) {
    el.close.addEventListener('click', () => { onClose?.(); });
    el.prompt.addEventListener('click', () => onTalk?.('prompt'));
    el.crew.addEventListener('click', () => onOrders?.());
    // Capture phase, so Esc closes the sheet before the pause key sees it, and the number keys never reach the game.
    doc.defaultView?.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (open) {
        if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose?.(); return; }
        const m = /^(Digit|Numpad)([1-9])$/.exec(e.code);
        if (m) { e.preventDefault(); e.stopPropagation(); choose(Number(m[2]) - 1); return; }
        if (e.code === 'Tab') { // keep focus inside the sheet
          const items = [...buttons, el.close]; const at = items.indexOf(doc.activeElement); const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at === items.length - 1 ? 0 : at + 1);
          e.preventDefault(); items[next].focus();
        }
        return;
      }
      if (e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      if (e.code === 'KeyN') { e.preventDefault(); onTalk?.('key'); } else if (e.code === 'KeyO') { e.preventDefault(); onOrders?.(); }
    }, true);
  }

  return {
    get isOpen() { return open; },
    show, hide, render,
    // The model the sheet shows: {title, sub, line, choices:[{verb, label, arg, aria, pressed}]}. A new line is read out once (the line has a polite live region).
    update(m) { if (open) render(m); },
    setPrompt(p) { // {id, text} or null
      if (!live()) return; const key = p ? `${p.id}|${p.text}` : ''; if (key === promptKey) return; promptKey = key;
      el.prompt.hidden = !p || open; if (p) { el.promptText.textContent = p.text; el.prompt.dataset.id = p.id; el.prompt.setAttribute('aria-label', `${p.text}. Press N or tap.`); }
    },
    setCrew(n, max) { if (!live()) return; const key = `${n}/${max}`; if (key === crewKey) return; crewKey = key; el.crew.hidden = n === 0; el.crewCount.textContent = `${n}/${max}`; el.crew.setAttribute('aria-label', `Orders: ${n} of ${max} companions (O)`); },
    setDharma(d, shown = true) { // {value, tier}
      if (!live()) return; const key = `${shown}|${d.value}|${d.tier}`; if (key === dharmaKey) return; dharmaKey = key;
      el.dharma.hidden = !shown; el.dharmaText.textContent = `Lamp: ${d.tier}`; el.dharma.dataset.tier = d.tier.toLowerCase(); el.dharma.dataset.level = String(Math.round((d.value + 6) / 3)); // 0..4 flame height
      el.dharma.setAttribute('aria-label', `Lamp of Dharma: ${d.tier}, ${d.value > 0 ? '+' : ''}${d.value}. Kind acts light your lamp. Harm makes it dim.`);
    },
    hidePrompt() { if (el.prompt) { el.prompt.hidden = true; promptKey = ''; } },
    moodWord: (m) => MOOD_WORD[m] || m,
  };
}
