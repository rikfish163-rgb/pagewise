# 页边 / Reading at the margin

A Chinese learning workspace, not a chat landing page. The actual lecture is the focal point; course shelves and independent discussions form its margins.

## Direction

Use near-white paper in the light theme and neutral charcoal in the dark theme. Use warm red for primary actions and links in light mode and soft coral in dark mode. Shared tokens live in `app/globals.css`, with detailed values in [the redesign plan](Pagewise-innei-ui-redesign.md). The default preset is Claude with a warm paper surface, serif reading headings and a clay accent. The account appearance controls offer ten complete visual systems, light, dark and system modes, local background preferences and individual font controls. The font choices include Inter, Google Sans, Figtree, Noto Serif SC, LXGW WenKai and installed fonts. Google Sans uses system sans-serif fallbacks for Chinese characters. Code uses JetBrains Mono. PDF/PPTX pages, images and KaTeX equations use their original colors and typography.

The appearance sheet also exposes ten complete visual systems derived from the reference study. Apple uses quiet white space, Linear compresses the interface into a dark technical rail, Claude keeps a warm serif reading surface, Spotify uses a dark green stage, Stripe uses a blue-violet gradient system, Ferrari uses black and red with hard corners, Airbnb uses coral hospitality surfaces, NVIDIA uses an engineering grid with acid green, Cursor uses warm gray and orange, and Starbucks uses forest green, cream and brass. A preset changes the shared material, geometry, typography defaults, accent palette and information density together. The accent, font, background and surface controls remain available for a second pass of personalization.

The desktop pairs an adjustable discussion margin with a flexible document stage and an optional shelf. Narrower layouts use overlaid shelves and discussion panels. The home page prioritizes resume reading and recent documents. Library search has a paper dialog and retains its result context while a document is open. On mobile the document has the full width and the discussion panel offers a return-to-reading control. The wide learning homepage uses maple and fan-shaped leaves with quieter small fragments. Project, reading and narrow layouts use static surfaces.

## Interaction contracts

- Each selection gets an independent local draft, persisted by the actual API on first question. The bundled sample is uploaded through the normal document endpoint before its first question.
- Pending replies and errors are keyed by discussion ID. Switching selections does not cancel or overwrite another reply.
- Course memory lists actual answered discussions and actual response references, never invented examples.
- Upload requires a course and PDF/PPTX. Delete confirms its actual cascading effect. API errors stay visible in the relevant discussion or dialog.
- Keyboard focus, readable labels, reduced motion and mobile reading are supported. Authentication fields support password managers and keep submitted secrets out of application logs.
- Pagewise drafts preserve their document and discussion ownership. Opening a citation restores the originating reader location. Saving a notebook displays the confirmed server status.
- The notebook uses a left index and a quiet writing surface with the existing paper, ink, warm red, muted text and border tokens. Note numbers identify real records; they are editable positive integers unique to the current account. The full notebook filters across projects and discussions, while the reading margin uses a compact note switcher.
- Each note keeps its own unsaved edits and server revision. One note may have several project or discussion sources. Moving or renaming a project updates those sources; removing a source document or discussion preserves the note and its source description. The old single notebook becomes “原学习笔记”.

## Authentication pages

The login, registration and password recovery pages use the shared system sans-serif stack for headings and fields. Their visual reference is the form hierarchy, spacing and input behavior of Google Accounts and GitHub. Pagewise uses its own split composition, book mark and navy actions. The desktop pairs a quiet introductory panel with the form. Phones use one naturally scrolling column.

The authentication token owner is `app/login/login.module.css`. Light mode uses a `#f5f7fa` canvas, `#ffffff` form surface, `#202936` text, `#657184` secondary text and `#244b74` primary action. Dark mode maps the same roles to `#171e28`, `#212c3a`, `#e6edf5`, `#a1aec0` and `#9bc0ee`. Controls use an 8px radius and 48px minimum height. `EmailPasswordForm`, `HumanVerification` and the existing email-link form consume this stylesheet and the shared Input and Button primitives.

Login uses an email address and password. Registration requires a display name of 2–30 characters, email address, password of 8–128 characters and six-digit email code. Recovery verifies the original email address and permits a prior email-code account to set its first password. The slider triggers Turnstile execution. Login and the first verification-email request validate the provider token on the server. Registration and recovery codes are purpose-bound, browser-bound and expire after ten minutes. Local UI previews use the official Turnstile test sitekey and identify test mode. Production validates the configured real hostname and request action. Form errors retain entries, explain correction and focus the affected control. Duplicate completion requests retain their operation ID and browser proof until expiry. Password changes revoke existing sessions.

## Initial audit and acceptance

The starter was a skeleton-only page with generic placeholder bars and English building-status copy. This was replaced, not cosmetically themed. The finished UI uses real lecture files, real uploads and real model-response states. The final pixel/interaction check is performed against the running integrated application by the main owner.

Model regression tests cover independent reply updates, per-document isolation and image-only selection labels. These tests are intentionally independent of backend correctness and visual acceptance.
