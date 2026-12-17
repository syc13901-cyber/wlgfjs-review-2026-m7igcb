(function () {
  'use strict';

  // ---------- sidebar active state ----------
  const navLinks = Array.from(document.querySelectorAll('.nav a[href^="#"]'));
  const sections = Array.from(document.querySelectorAll('main section[id]'));
  let activeId = '';

  function setActive(id) {
    if (id === activeId) return;
    activeId = id;
    navLinks.forEach((a) => {
      a.classList.toggle('active', a.getAttribute('href') === '#' + id);
    });
  }

  function updateActive() {
    const marker = window.scrollY + 150;
    let current = sections.length ? sections[0].id : '';
    for (const section of sections) {
      const top = section.getBoundingClientRect().top + window.scrollY;
      if (top <= marker) current = section.id;
      else break;
    }
    setActive(current);
  }

  window.addEventListener('scroll', updateActive, { passive: true });
  window.addEventListener('resize', updateActive);
  window.addEventListener('load', updateActive);
  updateActive();

  // ---------- PPT key-slide lightbox ----------
  const lightbox = document.getElementById('lightbox');
  if (!lightbox) return;

  const lightboxImg = document.getElementById('lightbox-img');
  const lightboxSource = document.getElementById('lightbox-source');
  const lightboxCaption = document.getElementById('lightbox-caption');
  const lightboxCount = document.getElementById('lightbox-count');
  const lightboxPdf = document.getElementById('lightbox-pdf');
  const closeBtn = document.getElementById('lightbox-close');
  const closeBtn2 = document.getElementById('lightbox-close-2');
  const prevBtn = lightbox.querySelector('.lightbox-nav.prev');
  const nextBtn = lightbox.querySelector('.lightbox-nav.next');

  let gallery = [];
  let index = 0;
  let previousFocus = null;

  function renderSlide() {
    const item = gallery[index];
    if (!item) return;
    const img = item.querySelector('img');
    lightboxImg.src = img ? img.currentSrc || img.src : '';
    lightboxImg.alt = item.dataset.caption || '';
    const card = item.closest('.ppt-card');
    const title = card ? card.querySelector('.ppt-title') : null;
    lightboxSource.textContent = title ? title.textContent.trim() : '';
    lightboxCaption.textContent = item.dataset.caption || '';
    lightboxCount.textContent = (index + 1) + ' / ' + gallery.length;
    lightboxPdf.href = item.getAttribute('href') || '#';
    prevBtn.hidden = gallery.length < 2;
    nextBtn.hidden = gallery.length < 2;
  }

  function openLightbox(items, startIndex) {
    gallery = items;
    index = startIndex;
    previousFocus = document.activeElement;
    renderSlide();
    lightbox.hidden = false;
    document.body.classList.add('lightbox-open');
    closeBtn.focus();
  }

  function closeLightbox() {
    lightbox.hidden = true;
    document.body.classList.remove('lightbox-open');
    lightboxImg.removeAttribute('src');
    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
  }

  function step(delta) {
    if (!gallery.length) return;
    index = (index + delta + gallery.length) % gallery.length;
    renderSlide();
  }

  document.querySelectorAll('.ppt-card').forEach((card) => {
    const items = Array.from(card.querySelectorAll('.slide-thumb'));
    items.forEach((item, i) => {
      item.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        openLightbox(items, i);
      });
    });
  });

  closeBtn.addEventListener('click', closeLightbox);
  closeBtn2.addEventListener('click', closeLightbox);
  prevBtn.addEventListener('click', () => step(-1));
  nextBtn.addEventListener('click', () => step(1));
  lightbox.addEventListener('click', (event) => {
    if (event.target === lightbox) closeLightbox();
  });
  document.addEventListener('keydown', (event) => {
    if (lightbox.hidden) return;
    if (event.key === 'Escape') closeLightbox();
    else if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'ArrowRight') step(1);
  });
})();
