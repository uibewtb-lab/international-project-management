// Navigation is outside the form, so changing sections never changes saved values.
let disposeIndex;
export function mountFormIndex(form, dialog) {
  disposeIndex?.();
  if (!['history-manual', 'progress'].includes(form.id)) return;
  const body = form.parentElement;
  const nav = document.createElement('nav');
  nav.className = 'form-index';
  nav.setAttribute('aria-label','填报目录');
  body.prepend(nav);
  const select = document.createElement('select');
  select.setAttribute('aria-label','跳转至填报卡片');
  const list = document.createElement('div');
  nav.append(select, list);
  let cards = [], current = -1, selected;
  function jump(i) {
    const card = cards[i];
    if (!card) return;
    if (card.tagName === 'DETAILS') card.open = true;
    card.scrollIntoView({block:'start'});
    selected = {card, top:dialog.scrollTop};
    highlight();
  }
  select.onchange = () => jump(select.selectedIndex);
  function highlight() {
    const line = dialog.querySelector('.dialog-head')?.getBoundingClientRect().bottom + 100;
    if (selected && selected.top !== dialog.scrollTop) selected = undefined;
    const active = cards.findIndex(card => card.contains(document.activeElement) &&
      document.activeElement.getBoundingClientRect().bottom > line - 100 &&
      document.activeElement.getBoundingClientRect().top < dialog.getBoundingClientRect().bottom);
    const chosen = cards.indexOf(selected?.card);
    const i = chosen >= 0 ? chosen : active >= 0 ? active : Math.max(0, cards.findLastIndex(card => card.getBoundingClientRect().top <= line));
    if (current === i || !cards.length) return;
    list.children[current]?.removeAttribute('aria-current');
    const button = list.children[i];
    button.setAttribute('aria-current','location');
    list.scrollTop = Math.min(button.offsetTop, Math.max(list.scrollTop,button.offsetTop + button.offsetHeight - list.clientHeight));
    select.selectedIndex = current = i;
  }
  function update() {
    const next = [...form.querySelectorAll('.fieldset, :scope > .form-grid:first-of-type')]
      .filter(el => el.getClientRects().length && !el.parentElement.closest('.fieldset') &&
        (el.matches('.form-grid') || el.querySelector(':scope > :is(h3,summary), :scope > .team-heading h3')));
    if (next.length === cards.length && next.every((card,i) => card === cards[i])) return;
    cards = next;
    current = -1;
    list.replaceChildren();
    select.replaceChildren();
    cards.forEach((card,i) => {
      const title = card.querySelector(':scope > :is(h3,summary), :scope > .team-heading h3');
      const name = title ? title.textContent.trim().replace(/（选填）$/,'') : '项目基本信息';
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.onclick = () => jump(i);
      list.append(button);
      select.add(new window.Option(name));
    });
    highlight();
  }
  const observer = new window.MutationObserver(update);
  observer.observe(form,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','open']});
  function onFocus() {
    selected = undefined;
    highlight();
  }
  form.addEventListener('focusin',onFocus);
  dialog.addEventListener('scroll',highlight);
  disposeIndex = () => {
    observer.disconnect();
    form.removeEventListener('focusin',onFocus);
    disposeIndex = undefined;
    dialog.removeEventListener('scroll',highlight);
    dialog.removeEventListener('close',disposeIndex);
  };
  dialog.addEventListener('close',disposeIndex);
  update();
}
