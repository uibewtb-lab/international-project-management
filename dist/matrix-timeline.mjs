export function attachTimeline(container, matrixMonth, onMonth) {
  const headers = [...container.querySelectorAll('[data-matrix-month]')];
  if (!headers.length) return;
  const fixed = container.querySelector('thead th');
  const monthPicker = document.querySelector('#matrix-filter [name="month"]');
  const center = () => fixed.offsetWidth + (container.clientWidth - fixed.offsetWidth) / 2;
  const target = headers.find((header) => header.dataset.matrixMonth === matrixMonth);
  if (target) container.scrollLeft = target.offsetLeft + target.offsetWidth / 2 - center();
  const detail = document.querySelector('#matrix-hover-detail');
  let activeTrigger;
  let drag;
  const closeMatrixDetails = () => {
    if (!activeTrigger) return;
    activeTrigger.setAttribute('aria-expanded', 'false');
    activeTrigger = undefined;
    detail.hidden = true;
  };
  const showDetails = (trigger) => {
    if (!trigger || trigger === activeTrigger || drag?.started) return;
    closeMatrixDetails();
    activeTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');
    detail.replaceChildren(trigger.nextElementSibling.content.cloneNode(true));
    detail.hidden = false;
    const anchor = trigger.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = detail;
    const above = anchor.top - height - 8;
    const left = Math.max(8, Math.min((anchor.left + anchor.right - width) / 2, window.innerWidth - width - 8));
    const below = anchor.bottom + 8;
    const top =
      below + height <= window.innerHeight - 8 || above < 8
        ? Math.min(below, window.innerHeight - height - 8)
        : above;
    detail.style.left = left + 'px';
    detail.style.top = Math.max(8, top) + 'px';
    detail.style.transformOrigin = above === top ? 'bottom center' : 'top center';
  };
  const monthTrigger = (event) => event.target.closest('.matrix-month-trigger');
  container.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'mouse' && !drag) showDetails(monthTrigger(event));
  });
  container.addEventListener('pointerout', (event) => {
    if (activeTrigger === monthTrigger(event) && !activeTrigger?.contains(event.relatedTarget)) closeMatrixDetails();
  });
  container.addEventListener('focusin', (event) => {
    const trigger = monthTrigger(event);
    if (trigger?.matches(':focus-visible')) showDetails(trigger);
  });
  container.addEventListener('focusout', (event) => {
    if (activeTrigger === monthTrigger(event)) closeMatrixDetails();
  });
  container.addEventListener('click', (event) => {
    const trigger = monthTrigger(event);
    if (!trigger || event.pointerType === 'mouse') return;
    if (trigger === activeTrigger) closeMatrixDetails();
    else showDetails(trigger);
  });
  container.addEventListener(
    'scroll',
    () => {
      closeMatrixDetails();
      const index = Math.round(
        (container.scrollLeft + center() - headers[0].offsetLeft) / headers[0].offsetWidth - 0.5
      );
      const header = headers[Math.max(0, Math.min(index, headers.length - 1))];
      matrixMonth = header.dataset.matrixMonth;
      monthPicker.value = matrixMonth;
      onMonth(matrixMonth);
    },
    { passive: true }
  );

  container.addEventListener('pointerdown', (event) => {
    if (
      event.pointerType !== 'mouse' ||
      event.button !== 0 ||
      event.target.closest('a,button:not(.matrix-month-trigger),input,select')
    )
      return;
    if (event.clientY - container.getBoundingClientRect().top >= container.clientHeight) return;
    drag = { id: event.pointerId, x: event.clientX, left: container.scrollLeft, started: false };
  });
  container.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const delta = event.clientX - drag.x;
    if (!drag.started) {
      if (Math.abs(delta) < 5) return;
      drag.started = true;
      closeMatrixDetails();
      container.setPointerCapture(event.pointerId);
      container.classList.add('matrix-dragging');
      window.getSelection()?.removeAllRanges();
    }
    event.preventDefault();
    const next = drag.left - delta;
    container.scrollLeft = Math.max(0, next);
    const pull = next < 0 ? 28 * (1 - Math.exp(next / 100)) : 0;
    container.style.setProperty('--matrix-pull', pull + 'px');
  });
  const endDrag = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag = undefined;
    container.classList.remove('matrix-dragging');
    container.style.removeProperty('--matrix-pull');
  };
  container.addEventListener('pointerup', endDrag);
  container.addEventListener('pointercancel', endDrag);
  container.addEventListener('lostpointercapture', endDrag);
  container.addEventListener('pointerleave', (event) => {
    if (!drag?.started) endDrag(event);
  });
  return closeMatrixDetails;
}
