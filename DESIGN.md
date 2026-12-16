---
name: Explain Anything — Playful Science
version: '1.0'
status: proposed-design-baseline
updated: '2026-12-09'
reference: https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/figma/DESIGN.md
colors:
  canvas: '#FFFFFF'
  surface: '#F7F7F5'
  ink: '#191919'
  muted: '#595959'
  border: '#E6E6E6'
  control-border: '#888888'
  primary: '#191919'
  primary-hover: '#333333'
  on-primary: '#FFFFFF'
  focus: '#005FCC'
  disabled-surface: '#E9E9E7'
  disabled-ink: '#707070'
  physics: '#DCEEB1'
  mathematics: '#C5B0F4'
  history: '#F4ECD6'
  biology: '#C8E6CD'
  economics: '#F3C9B6'
  technology: '#DCE8FA'
  series-blue: '#2457A6'
  series-orange: '#A64B16'
  series-green: '#26734D'
  series-purple: '#7046A3'
  series-teal: '#006C73'
  series-rose: '#A63357'
  success: '#216E39'
  warning: '#805300'
  error: '#B42318'
  success-surface: '#EAF5EC'
  warning-surface: '#FFF4D6'
  error-surface: '#FDEDEC'
typography:
  hero:
    fontFamily: 'Manrope, Inter, system-ui, sans-serif'
    fontSize: 64px
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: '-0.04em'
  heading-1:
    fontFamily: 'Manrope, Inter, system-ui, sans-serif'
    fontSize: 40px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: '-0.03em'
  heading-2:
    fontFamily: 'Manrope, Inter, system-ui, sans-serif'
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: '-0.02em'
  heading-3:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.6
  ui:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.45
  caption:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
  metric:
    fontFamily: 'Inter, system-ui, sans-serif'
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.15
  mono:
    fontFamily: 'JetBrains Mono, ui-monospace, monospace'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.6
rounded:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  full: 9999px
spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  xxl: 48px
  section: 64px
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.on-primary}'
    typography: '{typography.ui}'
    rounded: '{rounded.sm}'
    height: 44px
    padding: '0 16px'
  button-secondary:
    backgroundColor: '{colors.canvas}'
    textColor: '{colors.ink}'
    typography: '{typography.ui}'
    rounded: '{rounded.sm}'
    border: '1px solid {colors.control-border}'
    height: 44px
  input:
    backgroundColor: '{colors.canvas}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.sm}'
    border: '1px solid {colors.control-border}'
    height: 44px
  card:
    backgroundColor: '{colors.canvas}'
    textColor: '{colors.ink}'
    rounded: '{rounded.md}'
    border: '1px solid {colors.border}'
    padding: '{spacing.lg}'
  experiment:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.lg}'
    padding: '{spacing.lg}'
  metric:
    backgroundColor: '{colors.canvas}'
    textColor: '{colors.ink}'
    typography: '{typography.metric}'
    rounded: '{rounded.md}'
    border: '1px solid {colors.border}'
    padding: '{spacing.md}'
---

# Explain Anything — Playful Science

> Don't just read the answer. Interact with it.

## 1. Purpose and visual identity

Explain Anything is a consumer-facing generative educational workspace, not a chatbot, business dashboard, school LMS or marketing landing page. It should feel like a modern illustrated science magazine combined with a hands-on laboratory. Design for curious adults and learners, not a single age group or discipline.

The Figma design analysis is a visual reference, not a brand to reproduce. Borrow the neutral editorial frame, controlled pastel blocks, deliberate typography and flat modular composition. Do not copy Figma's logo, proprietary fonts, marketing copy or exact layouts. This product has its own identity: **Playful Science**.

Priority: scientific clarity and usable interaction > accessibility and consistent hierarchy > decorative expression. All three are expected; decorative choices must never compromise the first two.

MVP: light theme only. Dark mode is a later milestone, not an automatic inversion. English and Russian are first-class languages. This document governs design; existing AGENTS.md, PRODUCT.md, ARCHITECTURE.md and security requirements retain their authority over behavior and scope.

## 2. Color and visual semantics

The YAML tokens above are the canonical baseline. Map them to semantic CSS variables in the existing styling system; keep one source of truth in code and document deviations. No independent component-level brand palettes.

- White is the workspace canvas; soft paper is for navigation, subtle grouping and neutral experiment stages. Ink is the primary text and action color. Borders are thin and quiet; use the stronger control-border for inputs and interactive boundaries where required.
- Pastels represent broad topics, not correctness, risk or numeric magnitude. Physics lime, mathematics lavender, history sand, biology mint, economics peach, technology pale blue. Other topics use neutral paper; a user question can span multiple disciplines. One dominant tinted stage per exploration section; a gallery may use different tints on separate tiles. Avoid rainbow panels inside a single scientific visualization.
- Chart series use separate, darker data tokens. Start with blue and orange; add green, purple, teal and rose only as necessary. Do not use pale topic fills as the only encoding for data. Pair color with legends, line patterns, markers or labels. Use neutral baselines and preserve color assignments when data updates. Place data on white or another tested high-contrast background; test each palette combination rather than assuming it passes.
- Success, warning and error use their semantic color, text/icon and optional subtle background. Never infer status solely from color. A scientific result is not automatically green/red just because it increases/decreases.
- No atmospheric gradients, glassmorphism, neon, decorative shadows or tinted text with low contrast. Focus ring is visible blue, not a thematic accent. Native focus behavior must remain available.
- Normal text: at least 4.5:1 contrast; large text and meaningful graphic/control boundaries: at least 3:1 where WCAG 2.2 applies. Decorative hairlines need not serve as interactive boundaries. Disabled elements remain legible. Test selected, focus, hover, error and default states. No color-only information.

## 3. Typography and editorial hierarchy

Use Manrope for expressive titles, Inter for prose/controls/data and JetBrains Mono for code or technical identifiers. Use KaTeX for mathematical notation (including its accessibility output). These are proposed open-font families with Latin and Cyrillic coverage; verify actual font subsets, distribution and licenses during integration. Prefer existing local font infrastructure; do not make an external font request necessary to read the application. Retain system fallbacks.

- Hero: 56–72px desktop, 36–44px mobile (use responsive clamp). Exploration title: 32–40px desktop, 26–32px mobile. H2: 24–28px. H3: 18–20px. Body: 16px, line height 1.6, comfortable 60–75 characters per reading line. Controls: 14–16px. Captions: 12–14px, never the sole carrier of critical information.
- Use sentence case. Limit all caps to short optional editorial eyebrows; no long uppercase content. One H1 per page, heading levels follow document structure.
- Numbers and changing values use tabular figures to avoid layout jumps. Metrics include units and readable labels. Use locale-aware number formatting; avoid excessive precision, inconsistent units and unbroken long expressions. Code uses monospace, not explanatory prose.
- Make long Russian labels and text expansion work without truncating meaning. Font size must survive 200% zoom. Do not shrink body type to force a desktop layout onto a phone.

## 4. Layout and surfaces

Use the 4px-based spacing scale. Keep grouping intentional: 8–12px within closely related controls, 16–24px within blocks, 32–48px between major sections. Avoid nesting cards inside cards merely to draw more borders.

| Region | Desktop | Mobile |
|---|---|---|
| Header | 64px, compact brand + actions | 56px, brand + menu |
| Sidebar/history | 240–260px, optional collapse | accessible drawer |
| Main shell | max-width 1280px, centered | full width, 16px gutters |
| Reading column | 680–760px when primarily prose | full width |
| Visual workspace | 960–1120px where useful | full width; controls stack |
| Main gap | 24–32px | 16px |
| Experiment stage | 24px padding, 16px radius | 12–16px padding, 12px radius |

Breakpoints: under 640px single-column; 640–1023px adaptive two-column only if contents fit; 1024px+ desktop workspace. Collapse history sidebar before squeezing visualization. Use container-aware layout for generated Grid and Stack; do not rely only on viewport width. At 320 CSS px, no horizontal page overflow except locally scrollable intrinsically wide data tables/code with clear affordance. Use fluid sizing, not fixed pixel artboards.

Elevation: flat surfaces, 1px borders; shadow only for transient overlays (menu, dialog). Card radii 12–16px; control radii 8px. Round icon-only buttons when appropriate. No mandatory border on every paragraph or chart.

## 5. Application screens

### Home / discovery

The first screen is the product, not a long promotional page. Compact logo/wordmark, optional history/about. Main content centered with headline **What are you curious about?**, subhead **Turn any question into an interactive experience.** and a large question composer (maximum ~760px). Primary action: Explore. A short example placeholder, e.g. Why is the sky blue? Below: 3–6 diverse example questions on pastel topic tiles with simple original vector motifs. Minimal footer (OpenUI attribution and project link when available). No invented user counts or testimonials. Example tiles submit or populate the query according to clearly labeled behavior; do not misrepresent curated samples as fresh generation.

### Exploration workspace

Stable shell: compact navigation, history where available, new exploration action, follow-up composer and contextual actions that actually exist. Generative content: title and short explanation; one central useful visual/experiment; relevant controls; results and interpretation; assumptions and sources when applicable. Allow a text-first answer if interaction adds no educational value. The sequence is guidance, not a rigid template. A long explanation may use sections or a timeline rather than a dashboard.

Desktop: optional controls alongside a visualization when they fit; otherwise directly below. Mobile: title, visualization, labeled controls, results, then details; avoid sticky overlays covering content. Keep controls near what they change. If a visualization is updated, do not move focus or scroll unexpectedly. Follow-up generation should preserve previous content or clearly indicate replacement. No chat bubbles as default answer UI. Provide Reset only where meaningful, Share only if implemented and honest.

### History, gallery and public share

History is local-first per architecture. Use a simple list of exploration titles, optional topic and date; selected row has a neutral fill. Gallery, if delivered, uses a responsive modular grid. Public share, if delivered, renders the exploration with same theme and clearly distinguishes saved snapshots from live AI generation. Do not create dead placeholder actions for P1/P2 features.

### Loading, empty and error states

During streaming, show a calm, labeled progress state; render validated partial content as supported by installed OpenUI. Reserve useful visual space without misleading skeletons of fabricated content. Keep cancel accessible if implemented. Avoid indefinite animation or fake percentages. For invalid or failed generation show plain-language error, retry, and safe fallback; retain the question. Invalid individual components should fail locally if supported, with an accessible message rather than a broken canvas. Do not silently hide model limitations. Empty history invites exploration; no error is treated as an empty successful result.

## 6. Component contracts (visual layer)

These are styling and interaction contracts, not new SDK signatures. Match existing registered schemas and docs/COMPONENTS.md. Build wrappers/adapters only where needed.

| Component family | Rules |
|---|---|
| Stack / Grid | Responsive gaps from scale, min-width: 0, natural wrapping, no arbitrary widths from model. |
| Card / Section | White or soft paper; 12px radius, 16–24px padding; no obligatory border around everything. |
| Tabs / Accordion | Visible selected state, keyboard behavior and meaningful labels; no hidden critical assumptions. |
| Text / Formula | Semantic markup, natural wrapping, accessible equations, no raw HTML. |
| Button | Black primary, white outlined secondary, text tertiary; 44px targets, clear focus. One visually dominant action per group. |
| Slider / NumberInput | Visible label, units, current value, sensible range/step; keyboard-operable; optional paired numeric entry when precision matters. Local updates only. |
| Select / Toggle | Label and state; use native or accessible library semantics; not color-only. |
| Reset / Stepper / PlayPause | Explicit actions, predictable behavior, pause/stop support; disable only when impossible; no autoplay by default. |
| Metric | Value, label, unit; 24–32px number, 14px label; no decorative trend arrows or claims unless supported. |
| Table / Compare | Clear headers, aligned numeric columns, local scroll on narrow screens, no hidden essential columns. |
| Chart / FunctionPlot | Axis labels, units, legend where needed, stable scales or clear rescaling, actual data and text summary; see section 7. |
| SimulationCanvas / Diagram | Fit container, meaningful labels, no clipped content, safe primitives and bounded geometry; see section 7. |
| Timeline / AlgorithmVisualizer | Clear stage and count; active item uses label/outline as well as color; step forward/back, reset; maintain stable object identities. |
| SourceList / Callout | Source title + verified link where available; assumptions and limitations visible; descriptive text links, not decorative colored cards. |
| Image | Relevant educational imagery only; accessible alt text, reserved aspect ratio, no remote URL invented by model. |

## 7. Scientific visualization

A visualization exists to explain, not to fill the screen. Choose the simplest model that answers the question. Add controls only for meaningful variables. Use actual deterministic calculation results rather than model-invented data; label illustrative datasets clearly. Display assumptions near the experiment. No fake precision.

- Charts: show axis units and meaningful domain; bars start at zero unless clearly justified and labeled; line charts may use a justified nonzero domain. Avoid 3D charts and gratuitous dual axes. Use 2–3px lines, readable 12–14px labels, subtle gridlines, clearly distinguish baseline/active/comparison. Tooltips supplement persistent labels and keyboard-accessible summaries. A graph must update immediately when local inputs change; avoid layout jump, off-screen trajectories and mislabeled scales. Use responsive viewBox for vector diagrams and bounded drawing coordinates. Provide accessible result text or data table as appropriate.
- Simulations: use a neutral stage or one topic tint, with dark labels and validated contrast for each mark. Display coordinate frame, relevant units, and an explanation of what is being modeled. Vector length, axis and numeric outputs must agree. Distinguish schematic (not to scale) from quantitative. Any display scaling must be explicit or evident; autoscale when appropriate. Show reset and pause where relevant. Reduced motion users can step manually or read static state summaries.
- Algorithm diagrams: stable layout between steps, highlight current operation using outline/label plus color; show array indices or node IDs where relevant. Controls expose progress and allow reversal if state supports it.
- Formulas: use readable KaTeX output and accessible equivalent; map symbols to units/parameters; show calculation in meaningful steps when helpful. Avoid rendering untrusted HTML or SVG; sanitize supported URLs and textual payloads as architecture requires.

## 8. OpenUI generation and styling ownership

**The LLM decides what the interface contains; the design system decides what it looks like.**

Allowed model choices: registered semantic components, data, text, labels, bounded layout primitives, meaningful input ranges, registered functions, topic identifiers and approved visualization roles. The renderer maps semantic roles to deterministic tokens and responsive layout.

Not allowed: arbitrary CSS/style/class names, hex colors for application chrome, arbitrary fonts/radii/gaps, raw SVG/HTML/JS, arbitrary network calls, event-handler code, unsupported components or model-selected hidden/disabled states that bypass validation. Scientific data may encode meaningful literal colors only through a validated domain-specific contract when needed (e.g. wavelengths), never as arbitrary UI styling.

Use a shared ThemeProvider or equivalent CSS variable layer for shell, native controls, OpenUI custom components and charts. Adapt installed OpenUI theme interfaces after inspecting actual SDK; do not invent APIs. If default SDK styles differ, bridge them using supported overrides; do not fork the renderer for aesthetics. Keep style variants semantic and finite. Update prompt and schema only where current registry permits; no conflicting parallel source of component definitions.

Suggested semantic mappings (implementation names may follow existing repo): `--ea-canvas`, `--ea-surface`, `--ea-ink`, `--ea-muted`, `--ea-border`, `--ea-control-border`, `--ea-primary`, `--ea-focus`, `--ea-topic-*`, `--ea-series-*`, `--ea-radius-*`, `--ea-space-*`. Use CSS variables in chart config, SVG and controls consistently; verify actual computed styles.

## 9. Accessibility and motion

Target WCAG 2.2 AA practices; no claim of certification without audit. Use semantic landmarks, headings, programmatically associated labels, keyboard navigation and visible focus (2px focus ring with offset and tested contrast). Aim for 44x44px touch targets, including sliders' interactive hit region and icon controls. Avoid focus traps except managed modal dialogs; Escape closes transient surfaces when appropriate. Announce loading, completion and failures with appropriate live regions without announcing every streamed token or animation frame. Keep changing metric updates accessible without excessive announcements. Respect prefers-reduced-motion. Use 150–250ms transitions for UI feedback only; simulation time controls are distinct. No animation required to understand an answer. Do not animate numerical values inaccurately or add costly effects.

## 10. Implementation sequence for Codex

1. Read AGENTS.md, STATUS.md, relevant architecture, component and roadmap docs; inspect installed SDK and existing components. Preserve working starter. Do not spend the PoC milestone on polish.
2. Implement tokens and typography in existing CSS/theme system, light theme, responsive shell. Use actual approved fonts or documented fallbacks. Adapt existing renderer/theme in place.
3. Style reusable P0 primitives (controls, cards, charts, simulation stage, headings and status). Do not implement unnecessary P1 features or a second UI library just for this spec.
4. Exercise actual OpenUI generation on at least three distinct topics (e.g. motion, compound growth, sorting). Add a Russian and a long/unusual prompt. Compare visual consistency; local interactions must work without LLM calls.
5. Capture desktop and mobile screenshots; test normal, loading, error, keyboard, reduced motion and long-content states. Record actual test commands and results in docs/STATUS.md. Do not report unrun checks as passing.
6. Use this file when extending components. Keep model-facing registry aligned with real schemas. Do not create a hardcoded topic router or prebuilt lessons disguised as generative UI.

## 11. Design acceptance checklist

- [ ] Shell, generated components and all states use the same semantic design tokens.
- [ ] Three genuinely different generated exploration screens look like the same product; no fixed lesson-template routing.
- [ ] A new topic does not require inventing styles or updating a hardcoded topic route.
- [ ] Charts and simulations are legible, correctly scaled, labeled, and interactively functional at desktop and mobile sizes.
- [ ] Verify 320, 375, 768, 1024 and 1440 CSS px, plus 200% zoom; no unintended horizontal overflow or overlapping text.
- [ ] Test keyboard access, focus, accessible names, 44px target goals, contrast, status announcements and reduced motion; automated axe check if available plus manual checks.
- [ ] English and Russian text, long labels, formulas and decimal values do not break layout; no missing font glyphs.
- [ ] Loading, empty, unsupported and failure states are honest, useful and visually coherent.
- [ ] No arbitrary model styling, raw generated markup, secrets or unnecessary external network requests.
- [ ] P0 flows remain functional, automated checks pass, and evidence is recorded in STATUS.md.

## 12. Do / don't

Do: lead with a meaningful question and exploration; use generous whitespace; make interaction obvious; keep one coherent visual story per section; allow text where it is best; keep mathematical and scientific meaning intact.

Don't: mimic a chat transcript, corporate KPI grid or Figma branding; use arbitrary gradients, glow, glass cards, stock robot imagery, giant promotional banners, excessive nested cards, unreadably tiny labels, arbitrary LLM styling, decorative charts or misleading demos.

## 13. Reference and scope

See docs/DESIGN_REFERENCE.md for source details and adaptation rationale. This is a proposed design baseline prepared on 2026-12-09, not a claim that the current application implements it. Existing roadmap priorities, safety gates and local-only repository policy remain unchanged. No dark mode, Figma plugin, public deployment or paid font is required by this spec.
