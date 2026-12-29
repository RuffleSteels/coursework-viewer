# Vellum viewer and editor audit

## Hardening follow-up

The 11 findings below describe the original build. Changes now cover each finding. The original score is preserved as a baseline pending a fresh audit.

| Finding | Change and regression check |
| --- | --- |
| 1 | The editor opens a native confirmation with Keep editing focused. After inserting a text box, Enter and Escape both kept the editor open. Explicit Discard closed it. Closing while typing commits the inline text to the local draft first. |
| 2, 10 | Notes and bookmarks keep the latest snapshot, batch writes and warn before leaving with pending edits. Five quick keystrokes produced one request. A simulated HTTP 500 showed Retry. An edit made during a delayed retry survived reload. HTTP 409 preserved the draft and its downloaded JSON contained the latest text. |
| 3, 8 | The header and grid toolbar grow with their controls. At 320px and 390px, Download remained above the stage and a centre tap on Close Grid worked. |
| 4, 5, 9 | Space opened Bookmarks on slide one. Escape restored focus. Exit fullscreen stayed focused after 3.4 seconds of inactivity. Added field labels, selected states and larger swatches. Checked a long folder name with Arabic, Japanese and emoji. |
| 6 | Note labels and bodies use opaque dark surfaces with light text. The chosen colour appears as an accent. Inspected the default note over a white slide. |
| 7 | Slides, folders and bookmarks have Move to position controls. Moving slide one to position two retained its note. Folder and bookmark order persisted after reload. A cancelled touch drag left the note in place, the next drag moved it without zooming and a tap expanded it. |
| 11 | The mobile ribbon allows a visible scrollbar and adds scroll padding. Platforms that automatically hide scrollbars still need a physical-device check. |

Tested with a generated three-slide presentation and isolated accounts in Chrome, including simulated touch and network failures. Physical devices and screen readers remain untested. Downloaded draft files contain plain text, so keep them private. An exported draft is for manual recovery.

## Original audit

29 December 2026 · Impeccable technical audit · **10/20, acceptable with significant work needed**

**Implementation integrity failed.** The editor's discard prompt can discard work when a user explicitly selects **Keep editing**. The notes panel presents failed saves as if they succeeded. Fix these two paths first.

| Dimension | Score | Strongest evidence |
| --- | --- | --- |
| Accessibility | 1/4 | Keyboard input can trigger the wrong action. Focused fullscreen controls disappear. |
| Performance | 3/4 | Thumbnails render on demand, but every keystroke enqueues a note save. |
| Theming | 2/4 | The default note label measured 1.70∶1 on a white slide. |
| Responsive design | 2/4 | The mobile grid overlaps its own close control. The viewer header clips actions at 320px. |
| Implementation integrity | 2/4 | Native sharing dialogs and custom editor prompts have different keyboard rules. |

**11 findings** · 1 P0 · 6 P1 · 3 P2 · 1 P3. This is an audit of the area reached through Open. See the follow-up above for current status.

## P0 · Data loss

1. **Enter discards edits even on Keep editing** — Editor confirmation, `app/lib/deck/studio.js:171–200, 1433–1442`. Insert a text box, close the editor, focus Keep editing and press Enter. Chrome closed the editor and discarded the draft. The capturing document listener accepts every Enter. The overlay is a div, and initial focus also lands on Discard. Use a named modal dialog, put initial focus on Keep editing, and let the focused button handle Enter. Test both choices with Enter, Space, Escape and pointer input. WCAG 2.1.1, 2.4.3, 4.1.2. **$impeccable harden**

## P1 · Before release

2. **Note failures are silent** — Save integrity, `app/components/SlideViewer.tsx:693–697, 764–766, 1498`. With the notes endpoint returning HTTP 500, five characters appeared in the editor, five writes failed and no warning appeared. Keep the unsaved draft, announce save state, provide Retry and warn before leaving with pending edits. Test a conflict and a network interruption. WCAG 3.3.1, 4.1.3. **$impeccable harden**
3. **Close Grid is partly covered** — Responsive, `app/globals.css:334, 3726` and `app/components/SlideViewer.tsx:897–910`. At 390 × 844 the toolbar measured 80px of content in 63px of inner height. Chrome's simulated touch at the centre of Close Grid hit the grid instead. Selecting a thumbnail worked. Let the toolbar grow with its rows, give Close a stable position and let only the thumbnail area scroll. WCAG 1.4.10. **$impeccable adapt**
4. **Space advances instead of activating the focused button** — Keyboard, `app/components/SlideViewer.tsx:364–379`. Focus Bookmarks on slide one and press Space. The viewer moved to slide two and the drawer stayed closed. Exclude interactive targets and modified shortcuts. Check the same behaviour for navigation, grid and note controls. WCAG 2.1.1. **$impeccable harden**
5. **Fullscreen drops keyboard focus** — Accessibility, `app/components/SlideViewer.tsx:389–397, 949–987`. Focus Exit fullscreen and leave the pointer still. After 3.4 seconds the button disappeared, focus returned to the body and fullscreen remained active. Reveal controls on keyboard activity and keep the group mounted while it contains focus. Restore focus after exit. WCAG 2.4.3, 2.4.7. **$impeccable harden**
6. **Default note contrast fails** — Theming, `app/components/TextBlockLayer.tsx:156–162`. White text against the rendered gold note background (#d0c79e) measured 1.70∶1 on a white slide. Use a predictable opaque label surface and matching foreground or move custom colour to an indicator. Check both expanded and collapsed notes over photos and light and dark slides. WCAG 1.4.3 requires 4.5∶1 for this text. **$impeccable colorize**
7. **Reordering depends on dragging** — Interaction, `app/components/SlideViewer.tsx:588, 802, 917, 1354–1415`. Source inspection found drag handlers for slides, folders and bookmarks without equivalent move controls. Add labelled Move earlier/later and Move to position actions with focus retention and a position announcement. Verify the new order survives reopening. WCAG 2.1.1, 2.5.7. **$impeccable adapt**

## P2 · Next pass

8. **The private header runs under the stage** — Responsive, `app/globals.css:1686, 3641–3659`. At 320 × 700 Download wrapped behind the viewer. At 390px the filename touched the lower edge. Replace the fixed height with a layout that accounts for wrapped controls. Keep the stage in the remaining space. **$impeccable layout**
9. **Fields and drawers lack stable navigation cues** — Accessibility, `app/components/SlideViewer.tsx:1137, 1245–1297, 1320–1342`. The page input lacks a label, bookmark and folder names rely on placeholder text, and the drawer remained open after Escape. Give fields persistent names, expose the active drawer and selected colours programmatically, and return focus on dismissal. The swatches measured 18px with 6px spacing. Increase the touch area. This size alone does not establish a target-spacing failure. WCAG 3.3.2, 4.1.2. **$impeccable harden**
10. **Typing queues redundant snapshots** — Performance, `app/components/SlideViewer.tsx:764–766` and `app/lib/deck/client.js:231–245`. Five keystrokes produced five encrypted saves. Coalesce changes while retaining the latest pending draft, preserve version checks and flush on blur or explicit save. Verify with delayed responses. **$impeccable optimize**

## P3 · Discoverability

11. **The narrow editing ribbon hides its scroll affordance** — Editor, `app/lib/deck/studio.css:245–255, 885–895`. At 390px the text and video actions were cut off on the right. The ribbon can scroll, so these controls are reachable. Show a trailing fade or scroll affordance and bring keyboard focus into view. **$impeccable polish**

## Coverage and strengths

Used an isolated production build, two test accounts and a generated three-slide PPTX. Checked Chrome at 1280px and emulated 390px and 320px widths. Exercised real desktop fullscreen, keyboard navigation, synthetic touch taps, grid selection, bookmarks, new folder, note creation and editing, Home and Insert ribbons, layers, preview, discard, share, password unlock, stop sharing and publish/delete confirmation. The gallery uses IntersectionObserver for thumbnails. Grid Escape worked, and protected links required a password on reopening. The editor ribbon limits overflow to its own scroll area.

The Impeccable engine was unavailable. Scores use the skill rubric, source review, local browser assertions and screenshot measurements. No detector output is claimed. The font picker, revert and error prompt code was inspected without triggering every variant. Physical devices, screen readers, video playback, very large presentations, legacy admin screens and PDF-specific rendering were not tested.

## Recommended order

1. **$impeccable harden** — Correct discard and save behaviour before other work, then fix shortcut and focus handling.
2. **$impeccable adapt** and **$impeccable layout** — Fix the grid, header and drag alternatives at phone widths.
3. **$impeccable colorize** and **$impeccable optimize** — Correct note contrast and reduce queued saves.
4. **$impeccable polish** — Finish the ribbon and drawer details.

Run these separately or together. Repeat **$impeccable audit** after fixes using the same viewport sizes and failure cases.
