// Hollowgate site tweaks. The canvases and the notes' properties follow Obsidian's own look: the
// class names below are Obsidian's, and custom.scss carries the values from Obsidian's app.css.
//
// Build time:
// 1. Every note opens with a Properties block made from its frontmatter as written in the file
//    (Quartz's normalised copy adds a title and slugifies tags). A canvas card embeds its note's
//    rendered page, so the cards get the block too. Property types come from the vault's
//    .obsidian/types.json, else from the value, as Obsidian infers them; [[links]] resolve the
//    way Quartz resolves a link in the body.
// 2. Canvas pages: image cards get their filename label, and a node in a preset colour gets
//    Obsidian's mod-canvas-color-N class, so light and dark mode each show Obsidian's colour.
//    A group label in a custom colour gets Obsidian's light or dark text.
//
// In the browser (one inline script on every page):
// 3. The canvas page's left sidebar stays open across navigations (and reloads) until the reader
//    closes it. Restored only on wide screens, where the sidebar sits beside the canvas; on narrow
//    screens it covers the page, so it still closes when a link in it is followed.
// 4. Each canvas carries Obsidian's --zoom-multiplier, sqrt(1 / zoom), which keeps labels and
//    edges readable at any zoom; hg-zoomed-out when zoomed out far enough that Obsidian hides
//    card labels; and a dot grid that moves with the canvas, spaced as Obsidian spaces it.
import fs from "node:fs"
import path from "node:path"
import { CORE_SCHEMA, loadAll } from "js-yaml"
import { splitAnchor, transformLink } from "@quartz-community/utils/path"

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

  // Obsidian: labels hide at log2(zoom) <= -1.7; the grid is 20 canvas units, then 40, 80 and 160
  // below log2(zoom) -0.91, -2.16 and -3.3.
  const ZOOMED_OUT = Math.pow(2, -1.7)
  const gridSpacing = (zoom) => {
    const z = Math.log2(zoom)
    return z < -3.3 ? 160 : z < -2.16 ? 80 : z < -0.91 ? 40 : 20
  }
  const TRANSFORM = /translate\\(([-\\d.e]+)px,\\s*([-\\d.e]+)px\\)\\s*scale\\(([-\\d.e]+)\\)/
  const TRANSLATE = /translate\\(([-\\d.e]+)px,\\s*([-\\d.e]+)px\\)/
  const mod = (a, n) => ((a % n) + n) % n

  const trackZoom = () => {
    const observers = []
    for (const viewport of document.querySelectorAll(".canvas-viewport")) {
      if (viewport.dataset.hgZoom) continue
      viewport.dataset.hgZoom = "1"
      const container = viewport.closest(".canvas-container")
      const nodes = viewport.querySelector(".canvas-nodes")
      const n = nodes && TRANSLATE.exec(nodes.style.transform)
      // canvas coordinate 0 sits this far into the viewport (the plugin's padding minus the min x/y)
      const originX = n ? parseFloat(n[1]) : 0
      const originY = n ? parseFloat(n[2]) : 0
      // Writes go to the container, never to the viewport whose style is observed: a write there
      // queues another mutation, and the observer would call itself forever and freeze the page.
      const target = container ?? viewport.parentElement
      let last = ""
      const sync = () => {
        const m = TRANSFORM.exec(viewport.style.transform)
        const panX = m ? parseFloat(m[1]) : 0
        const panY = m ? parseFloat(m[2]) : 0
        const zoom = m ? parseFloat(m[3]) : 1
        if (!(zoom > 0) || !target) return
        const cell = gridSpacing(zoom) * zoom
        const state = [
          String(Math.sqrt(1 / zoom)),
          cell + "px " + cell + "px",
          mod(panX + originX * zoom, cell) + "px " + mod(panY + originY * zoom, cell) + "px",
        ]
        const key = state.join("|")
        if (key === last) return
        last = key
        target.style.setProperty("--zoom-multiplier", state[0])
        target.classList.toggle("hg-zoomed-out", zoom <= ZOOMED_OUT)
        target.style.backgroundSize = state[1]
        target.style.backgroundPosition = state[2]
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

// ---------------------------------------------------------------------------------------------
// hast helpers

const h = (tagName, properties = {}, children = []) => ({
  type: "element",
  tagName,
  properties,
  children,
})
const text = (value) => ({ type: "text", value })
const classesOf = (el) => {
  const c = el.properties?.className
  return Array.isArray(c) ? c.map(String) : typeof c === "string" ? c.split(/\s+/) : []
}
const addClass = (el, ...names) => {
  el.properties.className = [...new Set([...classesOf(el), ...names])]
}
function* walk(node) {
  for (const child of node.children ?? []) {
    if (child.type !== "element") continue
    yield child
    yield* walk(child)
  }
}

// Obsidian's property type icons (Lucide, as Obsidian draws them), keyed by type.
const ICONS = {
  text: [["path", { d: "M17 6.1H3" }], ["path", { d: "M21 12.1H3" }], ["path", { d: "M15.1 18H3" }]],
  multitext: [
    ["path", { d: "M3 12h.01" }],
    ["path", { d: "M3 18h.01" }],
    ["path", { d: "M3 6h.01" }],
    ["path", { d: "M8 12h13" }],
    ["path", { d: "M8 18h13" }],
    ["path", { d: "M8 6h13" }],
  ],
  date: [
    ["path", { d: "M8 2v4" }],
    ["path", { d: "M16 2v4" }],
    ["rect", { width: "18", height: "18", x: "3", y: "4", rx: "2" }],
    ["path", { d: "M3 10h18" }],
  ],
  datetime: [
    ["circle", { cx: "12", cy: "12", r: "10" }],
    ["polyline", { points: "12 6 12 12 16 14" }],
  ],
  aliases: [["polyline", { points: "15 17 20 12 15 7" }], ["path", { d: "M4 18v-2a4 4 0 0 1 4-4h12" }]],
  tags: [
    ["path", { d: "m15 5 6.3 6.3a2.4 2.4 0 0 1 0 3.4L17 19" }],
    [
      "path",
      {
        d: "M9.586 5.586A2 2 0 0 0 8.172 5H3a1 1 0 0 0-1 1v5.172a2 2 0 0 0 .586 1.414L8.29 18.29a2.426 2.426 0 0 0 3.42 0l3.58-3.58a2.426 2.426 0 0 0 0-3.42z",
      },
    ],
    ["circle", { cx: "6.5", cy: "9.5", r: ".5", fill: "currentColor" }],
  ],
  number: [
    ["rect", { x: "14", y: "14", width: "4", height: "6", rx: "2" }],
    ["rect", { x: "6", y: "4", width: "4", height: "6", rx: "2" }],
    ["path", { d: "M6 20h4" }],
    ["path", { d: "M14 10h4" }],
    ["path", { d: "M6 14h2v6" }],
    ["path", { d: "M14 4h2v6" }],
  ],
  checkbox: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }],
    ["path", { d: "m9 12 2 2 4-4" }],
  ],
}
const icon = (type) =>
  h(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      width: "24",
      height: "24",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "2",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      className: ["svg-icon", `lucide-${type}`],
      ariaHidden: "true",
    },
    (ICONS[type] ?? ICONS.text).map(([tag, props]) => h(tag, props)),
  )

// ---------------------------------------------------------------------------------------------
// Properties

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
const WIKILINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

/** The frontmatter as written in the file: Quartz's own copy is normalised. */
function rawFrontmatter(file) {
  const source = String(file.value ?? "")
  const match = FRONTMATTER.exec(source)
  if (!match) return undefined
  try {
    const docs = loadAll(match[1], { schema: CORE_SCHEMA })
    const data = docs[0]
    return data && typeof data === "object" && !Array.isArray(data) ? data : undefined
  } catch {
    return undefined // Quartz's frontmatter plugin reports the error
  }
}

/** Obsidian's type for a property: the vault's types.json, else what the value looks like. */
function propertyType(key, value, types) {
  if (key === "tags" || key === "tag") return "tags"
  if (key === "aliases" || key === "alias") return "aliases"
  if (types[key]) return types[key]
  if (Array.isArray(value)) return "multitext"
  if (typeof value === "number") return "number"
  if (typeof value === "boolean") return "checkbox"
  if (typeof value === "string" && DATE.test(value)) return "date"
  if (typeof value === "string" && DATETIME.test(value)) return "datetime"
  return "text"
}

function readTypes(ctx) {
  try {
    const dir = ctx.argv?.directory ?? "content"
    const json = JSON.parse(fs.readFileSync(path.join(dir, ".obsidian", "types.json"), "utf8"))
    return json?.types && typeof json.types === "object" ? json.types : {}
  } catch {
    return {}
  }
}

const isEmpty = (value) =>
  value === null ||
  value === undefined ||
  value === "" ||
  (Array.isArray(value) && value.length === 0)

const asString = (value) =>
  value === null || value === undefined
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value)

/** Text with its [[links]] as links resolved like Quartz resolves a link in the body. */
function linkify(value, resolve) {
  const out = []
  let last = 0
  for (const m of value.matchAll(WIKILINK)) {
    if (m.index > last) out.push(text(value.slice(last, m.index)))
    out.push(resolve(m[1].trim(), (m[2] ?? m[1]).trim()))
    last = m.index + m[0].length
  }
  if (last < value.length) out.push(text(value.slice(last)))
  return out
}

function propertyValue(type, value, resolve) {
  const empty = () => h("div", { className: ["metadata-input-longtext", "mod-empty"] }, [text("Empty")])
  if (type === "multitext" || type === "tags" || type === "aliases") {
    const items = (Array.isArray(value) ? value : isEmpty(value) ? [] : [value])
      .map(asString)
      .filter((item) => item !== "")
    if (items.length === 0) return [empty()]
    return [
      h(
        "div",
        { className: ["multi-select-container"] },
        items.map((item) =>
          h("div", { className: ["multi-select-pill"] }, [
            h(
              "div",
              { className: ["multi-select-pill-content"] },
              type === "tags" ? [text(item.startsWith("#") ? item.slice(1) : item)] : linkify(item, resolve),
            ),
          ]),
        ),
      ),
    ]
  }
  if (isEmpty(value)) return [empty()]
  if (type === "checkbox") {
    return [
      h("input", {
        type: "checkbox",
        className: ["metadata-input-checkbox"],
        checked: value === true,
        disabled: true,
      }),
    ]
  }
  if (type === "date" || type === "datetime") {
    return [h("div", { className: ["metadata-input-text", "mod-date"] }, [text(asString(value))])]
  }
  if (type === "number") {
    return [h("div", { className: ["metadata-input-number"] }, [text(asString(value))])]
  }
  return [h("div", { className: ["metadata-input-longtext"] }, linkify(asString(value), resolve))]
}

function propertiesBlock(data, types, resolve) {
  const keys = Object.keys(data)
  if (keys.length === 0) return undefined
  return h("div", { className: ["metadata-container", "hg-properties"], dataProperties: "" }, [
    h("div", { className: ["metadata-properties-heading"] }, [
      h("div", { className: ["metadata-properties-title"] }, [text("Properties")]),
    ]),
    h(
      "div",
      { className: ["metadata-properties"] },
      keys.map((key) => {
        const type = propertyType(key, data[key], types)
        return h("div", { className: ["metadata-property"], dataPropertyKey: key, dataPropertyType: type }, [
          h("div", { className: ["metadata-property-key"] }, [
            h("span", { className: ["metadata-property-icon"] }, [icon(type)]),
            h("span", { className: ["metadata-property-key-input"] }, [text(key)]),
          ]),
          h("div", { className: ["metadata-property-value"] }, propertyValue(type, data[key], resolve)),
        ])
      }),
    ),
  ])
}

/** A resolver of [[target]] for the page `fileSlug`, writing links as Quartz's Links plugin does. */
function linkResolver(ctx, fileSlug) {
  const allSlugs = new Set(ctx.allSlugs ?? [])
  const opts = { strategy: "shortest", allSlugs: ctx.allSlugs ?? [] }
  const dir = fileSlug.split("/").slice(0, -1)
  return (target, label) => {
    const href = transformLink(fileSlug, target, opts)
    const [rel, anchor] = splitAnchor(href)
    // the full slug the relative href points at, as in Links' canonicalSlug
    const parts = [...dir]
    for (const seg of rel.split("/")) {
      if (seg === "..") parts.pop()
      else if (seg !== "." && seg !== "") parts.push(seg)
    }
    const full = parts.join("/")
    const exists = allSlugs.has(full) || allSlugs.has(`${full}/index`)
    return h(
      "a",
      {
        href: href,
        className: ["internal", "internal-link", ...(exists ? [] : ["broken"])],
        dataSlug: full,
        dataNoPopover: exists ? undefined : true,
      },
      [text(label)],
    )
  }
}

function rehypeProperties(ctx, types) {
  return () => (tree, file) => {
    const data = rawFrontmatter(file)
    if (!data) return
    const block = propertiesBlock(data, types, linkResolver(ctx, String(file.data.slug ?? "")))
    if (block) tree.children.unshift(block)
  }
}

// ---------------------------------------------------------------------------------------------
// Canvas pages

// The hex values canvas-page writes for Obsidian's preset colours 1-6.
const PRESETS = { "#fb464c": 1, "#e9973f": 2, "#e0de71": 3, "#44cf6e": 4, "#53dfdd": 5, "#a882ff": 6 }
const NODE_COLOR = /--canvas-node-color:\s*(#[0-9a-fA-F]{3,8})/

/** Obsidian's rule for text on a colour: dark when (r*299 + g*587 + b*114) / 1000 >= 150. */
function foregroundOf(hex) {
  let v = hex.slice(1)
  if (v.length === 3 || v.length === 4) v = [...v.slice(0, 3)].map((c) => c + c).join("")
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16))
  if ([r, g, b].some(Number.isNaN)) return undefined
  return (r * 299 + g * 587 + b * 114) / 1000 >= 150 ? "mod-foreground-dark" : "mod-foreground-light"
}

function rehypeCanvas() {
  return () => (tree) => {
    for (const el of walk(tree)) {
      const classes = classesOf(el)
      if (!classes.includes("canvas-node")) continue

      const color = NODE_COLOR.exec(String(el.properties.style ?? ""))?.[1]?.toLowerCase()
      if (color) {
        addClass(el, "is-themed")
        const preset = PRESETS[color]
        if (preset) addClass(el, `mod-canvas-color-${preset}`)
        else if (classes.includes("canvas-node-group")) {
          const label = el.children.find((c) => c.type === "element" && classesOf(c).includes("canvas-group-label"))
          const fg = foregroundOf(color)
          if (label && fg) addClass(label, fg)
        }
      }

      if (classes.includes("canvas-node-image")) {
        const img = el.children.find((c) => c.type === "element" && c.tagName === "img")
        const name = img?.properties?.alt
        if (name) el.children.unshift(h("div", { className: ["canvas-node-label"] }, [text(String(name))]))
      }
    }
  }
}

export default function HollowgateUi() {
  return {
    name: "HollowgateUi",
    htmlPlugins(ctx) {
      return [rehypeProperties(ctx, readTypes(ctx))]
    },
    virtualPageHtmlPlugins() {
      return [rehypeCanvas()]
    },
    externalResources() {
      return {
        js: [{ script, loadTime: "afterDOMReady", contentType: "inline" }],
      }
    },
  }
}
