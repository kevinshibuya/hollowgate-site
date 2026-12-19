// Hollowgate site tweaks, shipped as one inline client script on every page.
// 1. The canvas page's left sidebar stays open across navigations (and reloads) until the reader
//    closes it. Restored only on wide screens, where the sidebar sits beside the canvas; on narrow
//    screens it covers the page, so it still closes when a link in it is followed.
// 2. Each canvas viewport carries its zoom as --hg-zoom, and each group label its length as --hg-len,
//    so custom.scss can keep group labels at a readable on-screen size at every zoom.
const script = `(() => {
  if (window.__hollowgateUi) return
  window.__hollowgateUi = true

  const KEY = "hollowgate.canvasSidebarOpen"
  const WIDE = "(min-width: 801px)"
  const read = () => { try { return localStorage.getItem(KEY) === "1" } catch { return false } }
  const write = (open) => { try { localStorage.setItem(KEY, open ? "1" : "0") } catch {} }

  // The canvas plugin toggles .canvas-sidebar-open on its button's own listener, which runs before
  // this one, so the class already shows the new state here.
  document.addEventListener("click", (e) => {
    const toggle = e.target instanceof Element && e.target.closest(".canvas-sidebar-toggle")
    const page = toggle && toggle.closest('.page[data-frame="canvas"]')
    if (page) write(page.classList.contains("canvas-sidebar-open"))
  })

  const restoreSidebar = () => {
    const page = document.querySelector('.page[data-frame="canvas"]')
    if (!page || !read() || !window.matchMedia(WIDE).matches) return
    page.classList.add("hg-no-anim", "canvas-sidebar-open")
    requestAnimationFrame(() => requestAnimationFrame(() => page.classList.remove("hg-no-anim")))
  }

  const SCALE = /scale\\(([-\\d.e]+)\\)/
  const trackZoom = () => {
    const observers = []
    for (const viewport of document.querySelectorAll(".canvas-viewport")) {
      if (viewport.dataset.hgZoom) continue
      viewport.dataset.hgZoom = "1"
      for (const label of viewport.querySelectorAll(".canvas-group-label")) {
        label.style.setProperty("--hg-len", String(Math.max(8, label.textContent.trim().length)))
      }
      const sync = () => {
        const m = SCALE.exec(viewport.style.transform)
        const zoom = m ? parseFloat(m[1]) : 1
        if (zoom > 0) viewport.style.setProperty("--hg-zoom", String(zoom))
      }
      sync()
      const observer = new MutationObserver(sync)
      observer.observe(viewport, { attributes: true, attributeFilter: ["style"] })
      observers.push(observer)
    }
    if (observers.length && typeof window.addCleanup === "function") {
      window.addCleanup(() => observers.forEach((o) => o.disconnect()))
    }
  }

  const onNav = () => {
    restoreSidebar()
    trackZoom()
  }
  document.addEventListener("nav", onNav)
  if (document.querySelector(".canvas-viewport") || document.querySelector('.page[data-frame="canvas"]')) {
    // "nav" may already have fired for the first page before this script ran.
    onNav()
  }
})()`

export default function HollowgateUi() {
  return {
    name: "HollowgateUi",
    // Quartz loads a transformer only if it has a processing hook; this one transforms nothing.
    htmlPlugins() {
      return []
    },
    externalResources() {
      return {
        js: [{ script, loadTime: "afterDOMReady", contentType: "inline" }],
      }
    },
  }
}
