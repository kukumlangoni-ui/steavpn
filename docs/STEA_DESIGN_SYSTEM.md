# STEA Design System

The canonical visual identity for the STEA technology product family.
STEA VPN is the first reference implementation. This document is the
single source of truth for reproducing the same family identity in
**STEA Classroom**, **STEA Websites**, and **STEA 360**.

> Reading this end-to-end before starting any new STEA product is required.
> The goal is family recognition: a person who has seen one STEA product
> should immediately recognize the next one as belonging to the same
> technology company — while each product stays specialized for its users.

---

## 1. Brand philosophy

STEA products are **serious technology tools**, not marketing surfaces.

The visual language is:

- **Clean / light SaaS** — soft white surfaces, deep ink text, generous whitespace.
- **Technical and confident** — thin borders, restrained elevation, strong hierarchy.
- **Warm gold/orange micro-accent** — the STEA brand color is an *accent*, never a wash.
- **Editorial restraint** — no neon, no glassmorphism overload, no glowing blobs,
  no random animations, no oversized dashboard widgets, no AI-style hero sections.

STEA products are **NOT** dark clones of the Isaya portfolio. The Isaya portfolio
is dark/editorial; STEA products are light/technical. They share *craft* and *DNA*,
not literal styling.

---

## 2. The S mark (family anchor)

Canonical source: `public/branding/stea-logo-original.png`
- 1024×1024 RGBA, transparent background.
- Used unchanged across **every** STEA product. The symbol never changes.

Rules:
- **Never** redraw, approximate, replace with an emoji, or substitute plain "S" text.
- **Never** stretch, squash, or place on ugly boxed white backgrounds.
- **Never** over-glow it. A very subtle gold/orange edge light is the only effect allowed.
- Use `<SteaMark />` so every product pulls the same source file.

---

## 3. Product lockup

Structure: **[S mark] STEA {ProductName}**

```
[S] STEA VPN          [S] STEA Classroom
[S] STEA Websites     [S] STEA 360
```

- The **S symbol** is constant. The **product name** changes.
- Do **not** create separate redesigned logos per product.
- Render lockups with `<SteaBrand product="..." />`.

```tsx
import { SteaBrand } from '@/components/stea';
<SteaBrand product="VPN" />              // header
<SteaBrand product="VPN" href={null} />  // auth screens (no link)
<SteaBrand product="VPN" qualifier="Admin" />  // admin
```

---

## 4. Color tokens

Defined as CSS custom properties in `app/globals.css` (`:root`) and mirrored
as Tailwind semantic colors in `tailwind.config.js`.

### Brand
| Token | Value | Use |
|---|---|---|
| `--stea-brand` / `stea-primary` | `#E88A1E` | Primary accent, CTAs |
| `--stea-brand-strong` | `#D07A16` | Pressed / hover-strong |
| `--stea-brand-soft` | `#FDF0E0` | Tinted backgrounds |

### Ink / text
| Token | Value | Use |
|---|---|---|
| `--stea-ink` / `stea-ink` | `#1A1A2E` | Deep navy hero surfaces, avatar |
| `--stea-text` / `stea-text-primary` | `#1A1A2E` | Body / heading text |
| `--stea-text-secondary` | `#4A4A5A` | Supporting copy |
| `--stea-text-muted` / `stea-text-light` | `#8A8A9A` | Captions, placeholders |

### Surfaces
| Token | Value | Use |
|---|---|---|
| `--stea-surface` / `stea-bg-primary` | `#FAFAFA` | Page background |
| `--stea-surface-elevated` / `stea-surface` | `#FFFFFF` | Cards, elevated panels |
| `--stea-surface-sunken` / `stea-bg-secondary` | `#F5F6F8` | Inset wells, inactive tabs |

### Borders
| Token | Use |
|---|---|
| `--stea-border` / `stea-border` | Default 1px hairline |
| `--stea-border-hover` | Brand-tinted on hover |
| `--stea-border-subtle` / `stea-border-subtle` | Divider lines |

### Status (semantic — never use brand orange for state)
| Token | Value | Meaning |
|---|---|---|
| `stea-success` | `#22C55E` | Connected / online / active |
| `stea-warning` | `#F59E0B` | Expiring / pending / trial |
| `stea-danger` | `#EF4444` | Expired / offline / error |
| `stea-info` | `#3B82F6` | Secure / informational / blue technical glow |

> **Critical rule:** brand orange = brand/CTA only. Status uses green/amber/red/blue.
> Render status with `<SteaStatusBadge kind="..." />`.

---

## 5. Brand gradient utilities

Centralized in `app/globals.css`. **Always** use these instead of inline
`bg-gradient-to-r from-[#E88A1E]...`.

| Utility | Purpose |
|---|---|
| `.stea-brand-gradient` | 135° two-color brand gradient |
| `.stea-brand-gradient-to-r` | Horizontal two-color — primary CTAs, toggle active |
| `.stea-brand-text-gradient` | Two-color text clip — headings |
| `.stea-brand-text-gradient-tri` | Tri-color text clip (`#E88A1E → #F59E0B → #FBBF24`) |
| `.stea-brand-atmosphere` | Subtle rgba wash for accent strips |
| `.stea-brand-atmosphere-soft` | Lower-intensity atmosphere |

**Classification before editing:** only centralize A (brand primary),
B (brand text), C (brand atmosphere). Leave **E — special/per-app
decorative gradients** (e.g. per-card accent color systems, prop-driven
hero accents, avatar tiles) untouched.

---

## 6. Typography

- Type scale uses Tailwind arbitrary values (`text-[15px]`, `text-[17px]`…)
  plus a display class `text-display-h1` for the largest hero headline.
- Headings: `font-bold tracking-tighter`.
- Body: `leading-relaxed text-stea-text-secondary`.
- Product lockup wordmark: `font-bold tracking-tight`, `STEA` in ink +
  product name in brand orange.

---

## 7. Spacing & layout

| Token | Value |
|---|---|
| `--stea-container-max` | `1200px` |
| `--stea-container-padding` | `16px` (12px on mobile <640px) |
| `--stea-header-height` | `64px` desktop / `48px` mobile |
| `--stea-button-height` | `44px` (Apple HIG minimum touch target) |
| `--stea-button-height-lg` | `56px` |

Rules (non-negotiable):
- No horizontal scroll: `overflow-x: hidden` on `html, body`.
- All `img/svg/video` responsive: `max-width: 100%; height: auto`.
- Mobile hero images: responsive height `250–320px` with `object-fit: cover`.

---

## 8. Radius & shadows

| Token | Value |
|---|---|
| `stea-radius-sm` / `rounded-stea-sm` | small chips |
| `stea-radius` / `rounded-stea` | default |
| `stea-radius-lg` / `rounded-stea-lg` | cards, buttons |
| `stea-shadow-sm` / `shadow-stea-sm` | resting cards |
| `stea-shadow-md` / `shadow-stea-md` | hover, featured |
| `stea-shadow-lg` / `shadow-stea-lg` | auth cards |
| `stea-shadow-xl` / `shadow-stea-xl` | hero product frame |
| `stea-glow` / `shadow-stea-glow` | warm CTA hover glow |

---

## 9. Buttons — `<SteaButton />`

Variants: `primary | secondary | ghost | danger | icon`.
Sizes: `sm | md | lg`.

- **Primary**: `.stea-brand-gradient-to-r`, white text, `shadow-stea-md`,
  hover = `shadow-stea-lg` + `hover:-translate-y-px` (small lift, no bounce).
- **Secondary**: white surface, thin border, navy text; hover brightens border.
- **Icon**: square, border, used for nav/utility actions.
- Arrow affordance: `.stea-arrow` moves `3–4px` right on group hover.
- All buttons ≥44px touch target, `focus-visible:ring-2 ring-stea-primary/50`.

```tsx
<SteaButton variant="primary" href="/pricing" arrow>Get Started</SteaButton>
```

---

## 10. Forms / inputs

Shared input shape (used on all auth + admin forms):

```
h-12 min-h-[48px] rounded-xl border border-stea-border bg-stea-bg-primary
text-stea-text-primary placeholder:text-stea-text-light
focus:border-stea-primary focus:ring-2 focus:ring-stea-primary/20
```

- Labels: `text-sm font-semibold text-stea-text-secondary`.
- Errors: `role="alert"`, `border-red-100 bg-red-50 text-red-600`.
- Password toggle: `aria-label`, ≥40px target.

---

## 11. Cards — `<SteaCard />`

Variants: `standard | flat | elevated | pricing | status`.
- White surface, 1px hairline border, `rounded-stea-lg`, restrained shadow.
- Hover (interactive): `translateY(-3 to -4px)`, border strengthens, optional warm edge light.
- Featured pricing card: brand border + ring + slight scale.

---

## 12. Navigation — header

Canonical STEA family header:

```
LEFT:  [S] STEA VPN
CENTER: Home · Features · Servers · Pricing · Download · Guide · FAQ · Support
RIGHT: language · account
```

**Premium nav indicator** (one shared element, never separate lines):
- Active route: indicator rests under active page.
- Hover: same indicator glides under hovered item.
- Mouse leaves: indicator returns to active route.
- Click: new page becomes resting position.
- Easing: `cubic-bezier(.22,1,.36,1)` (≈320–420ms).
- `prefers-reduced-motion`: instant/minimal movement.

Implemented with a single `motion.span layoutId="nav-active-underline"`
using `.stea-brand-gradient-to-r`. Mobile: accessible drawer (Escape,
focus management, body scroll lock, `aria-modal`).

---

## 13. Status language — `<SteaStatusBadge />`

Kinds: `connected | online | active | protected | secure | expiring |
pending | trial | expired | offline | error | disconnected`.

- Dot + label, semantic colors only (green/amber/red/blue).
- Connected/online/active may pulse with `.animate-ping-slow`.

---

## 14. Loading signature — `<SteaLoader />`

Restrained: small spinner, optional S mark, `role="status" aria-live="polite"`.
Also `SteaLoaderSkeleton` (shimmer) and `SteaLoaderPage` (full-screen with S mark).
No giant spinners, no flashy animation. Use for high-level page loads only.

---

## 15. Motion language

One signature easing: `cubic-bezier(.22, 1, 0.36, 1)`.

| Duration token | Value | Use |
|---|---|---|
| `--stea-duration-fast` | 160ms | small state changes |
| `--stea-duration-normal` | 260ms | hover / cards / nav |
| `--stea-duration-slow` | 550ms | large section reveals |

Patterns:
- Entrance: `opacity 0→1`, `translateY 16–24px → 0`.
- Cards: `translateY 0 → -4px` on hover.
- Arrows: `translateX 0 → 3–4px`.
- Images: `scale 1 → ~1.015`.
- Nav: shared underline glide.

**No bounce, no elastic, no aggressive zoom.** All motion disabled under
`@media (prefers-reduced-motion: reduce)` in `globals.css`. Content must
remain accessible without animation (never hide essential content behind JS).

---

## 16. Responsive behavior

Audit breakpoints: 1440 / 1280 / 1024 / 768 / 430 / 390 / 360.
- No horizontal overflow at any width.
- Header collapses to drawer <lg.
- Hero remains strong on mobile (centered, single column).
- Pricing cards stack; CTAs ≥44px.
- Logo does not oversize on small screens.

---

## 17. Accessibility

- Keyboard navigation across nav, drawer, forms, modals.
- `focus-visible` rings on all interactive elements.
- `aria-label` / `aria-expanded` / `aria-controls` / `aria-modal` where applicable.
- Form labels associated with inputs; `role="alert"` on errors.
- Color contrast meets AA on light surfaces.
- `prefers-reduced-motion` fully respected — functionality unchanged.

---

## 18. PWA / app identity

- `manifest.json`: `theme_color #E88A1E`, `background_color #FAFAFA`,
  `display standalone`, 192/512 `any` + 512 `maskable` icons.
- `favicon.ico`, `favicon-16/32`, `apple-touch-icon.png` present.
- Canonical S mark at `/branding/stea-logo-original.png` is the **source**
  only — never replace required square PNG app icons with the transparent asset.

---

## 19. Family signatures (DNA)

These subtle signatures repeat across every STEA product:

1. Official **S mark**.
2. Warm **gold/orange micro-accent**.
3. Deep **ink typography**.
4. Thin **premium borders**.
5. Soft **elevated surfaces**.
6. Smooth **gliding navigation indicator**.
7. Small controlled **arrow motion** (`→` / `↗`).
8. Restrained **blue technical glow** where appropriate.
9. Very **clean spacing**.
10. Product **lockup**: STEA + product name.

---

## 20. Migrating another STEA product

To apply this system to **STEA Classroom**, **STEA Websites**, or **STEA 360**:

1. **Copy the primitives folder** `components/stea/` verbatim
   (`SteaMark`, `SteaBrand`, `SteaButton`, `SteaCard`, `SteaStatus`,
   `SteaLoader`, `index.ts`).
2. **Copy the token layer** from `app/globals.css` (`:root` STEA variables +
   utility classes + reduced-motion block) and the `stea` extend block in
   `tailwind.config.js`.
3. **Copy the master S logo** to `public/branding/stea-logo-original.png`.
4. **Swap the product name** everywhere `<SteaBrand>` is used:
   `<SteaBrand product="Classroom" />` etc. The S mark and tokens stay identical.
5. **Use the same header/footer skeleton**: header = lockup + center nav +
   shared glide indicator; footer = lockup + resources + ecosystem strip.
6. **Keep status semantic**: green/amber/red/blue — never brand orange for state.
7. **Respect product specialization**: Classroom may have course cards, 360 may
   have a viewer — but they share radius, border, shadow, motion, spacing, buttons.
8. **Run the regression audit**: `node scripts/stea-design-audit.js` —
   confirm logo, brand component, tokens, reduced-motion, favicon, manifest exist.

The result: each product is specialized for its users but unmistakably belongs
to the same STEA world.

---

## 21. Intentionally left as custom (E classification)

These inline brand-colored styles remain **on purpose** and should not be
forced into generic utilities:

- **Per-card / per-app accent gradients** (e.g. `Features.tsx` multi-color
  card system, guide app tiles with distinct colors per app) — decorative
  color coding, centralizing would homogenize semantic meaning.
- **Prop-driven hero atmospheres** (e.g. `PageHero.tsx` default accent) —
  overridable per page; forcing a utility breaks the prop contract.
- **Admin avatar tile** — unique 135° avatar treatment.
- **Self-contained form styling** in legacy `public/i18n.js` — separate legacy
  language drawer outside the React design system.
- **PWA `theme_color` / metadata `themeColor`** — correct brand value, keep.

---

*STEA VPN — the reference implementation. Built to be copied, not re-imagined.*
