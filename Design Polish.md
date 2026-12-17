Act as a senior frontend engineer, UI/UX designer, and design systems specialist with expertise in building premium, production-ready digital products.
Conduct a comprehensive design and usability audit of my existing application. Inspect the entire codebase, including pages, layouts, reusable components, stylesheets, animations, typography, responsive behaviour, and design tokens.
Your objective is to make the application feel professionally designed, visually cohesive, intentional, accessible, and production-ready rather than a generic AI-generated interface.
Apply the following 17 design polish principles throughout the application.

1. Reduce unnecessary alignment lines
   Establish consistent visual alignment across headings, paragraphs, cards, icons, buttons, and containers.
   Eliminate unnecessary indentation and inconsistent spacing.
   Use a consistent grid and spacing system.
   Ensure elements share common alignment axes wherever appropriate.
2. Implement metadata and social preview images
   Add appropriate page titles and meta descriptions.
   Implement Open Graph and Twitter Card metadata.
   Create or configure branded social preview images.
   Verify favicon, canonical URLs, and other relevant SEO metadata.
   Ensure shared links look professional across social platforms.
3. Ensure smooth animations
   Maintain animations above 24 FPS, targeting 60 FPS wherever possible.
   Prefer GPU-friendly CSS transforms and opacity transitions.
   Avoid unnecessary layout recalculations and expensive animations.
   Make transitions smooth, purposeful, and responsive.
   Respect reduced-motion accessibility preferences.
4. Maintain consistent colour hues
   Ensure lighter and darker variations of each brand colour maintain a consistent hue.
   Use a systematic colour palette rather than arbitrary hexadecimal values.
   Prefer OKLCH or HSL where appropriate.
   Maintain consistency across backgrounds, borders, buttons, shadows, and interactive states.
5. Keep button text on one line
   Prevent button labels from wrapping unnecessarily.
   Ensure icons and text are correctly aligned.
   Maintain consistent button heights, padding, and spacing.
   Handle smaller screens through responsive layouts rather than awkward text wrapping.
6. Use eased gradients
   Replace abrupt gradient transitions with smooth, natural colour progression.
   Use intermediate colour stops where necessary.
   Avoid visible hard lines in gradients and image overlays.
   Ensure gradients enhance visual depth without becoming distracting.
7. Use slashed zeros in code
   Enable slashed-zero typography in code blocks, technical identifiers, and relevant numerical displays.
   Use appropriate monospace fonts.
   Apply font-variant-numeric: slashed-zero where supported.
   Ensure users can easily distinguish between the letter O and the number 0.
8. Fade overlapping elements as a group
   When overlapping elements require transparency or fading, apply the effect to the group rather than each individual element.
   Avoid exposing awkward intersections and overlapping boundaries.
   Use wrapper-level opacity, masks, or compositing where appropriate.
   Preserve clean visual layering.
9. Make highlights stand out
   Establish a clear visual hierarchy.
   Ensure important actions, selected states, and highlighted information are immediately recognisable.
   Avoid giving every element equal visual emphasis.
   Use contrast, typography, spacing, and colour intentionally.
10. Follow the existing design system
    Identify and reuse the application’s existing design tokens and components.
    Maintain consistent typography, spacing, colours, border radii, shadows, and iconography.
    Consolidate duplicated or conflicting styles.
    Avoid introducing unrelated visual patterns.
    If no formal design system exists, establish one based on the application’s existing brand identity.
11. Preserve accessible focus rings
    Never remove keyboard focus indicators without providing an accessible replacement.
    Implement consistent :focus-visible states.
    Ensure focus rings have sufficient contrast.
    Verify keyboard navigation across forms, buttons, links, menus, and dialogs.
12. Eliminate unintended horizontal scrolling
    Audit every page for horizontal overflow.
    Ensure layouts adapt correctly to mobile, tablet, and desktop screens.
    Fix overflowing text, images, cards, tables, and navigation elements.
    Address the underlying layout issue rather than simply hiding overflow.
    Preserve intentional horizontal scrolling only where functionally necessary.
13. Avoid thin, small text
    Improve the readability of small typography.
    Avoid excessively light font weights for captions, descriptions, labels, and secondary information.
    Maintain accessible font sizes, line heights, and contrast.
    Ensure text remains legible across different devices and display resolutions.
14. Communicate urgency through words
    Use clear, meaningful language to communicate warnings, errors, deadlines, and urgent actions.
    Do not rely exclusively on red colours or visual indicators.
    Use descriptive labels and appropriate icons.
    Avoid artificial urgency and manipulative design patterns.
15. Implement proper full-screen experiences on iOS
    Use modern viewport units such as dvh, svh, and lvh where appropriate.
    Account for Safari’s dynamic address bar and browser controls.
    Respect device safe areas using env(safe-area-inset-\*).
    Prevent content from being obscured by browser chrome, notches, or home indicators.
    Ensure full-screen layouts behave correctly on mobile devices.
16. Tint shadows according to surrounding colours
    Avoid generic grey or black shadows on strongly coloured backgrounds where they appear unnatural.
    Use subtle, colour-aware shadows that complement the surrounding surface.
    Maintain consistent elevation levels throughout the application.
    Avoid excessive shadows and unnecessary visual depth.
17. Hang quotation marks
    Apply optical alignment to prominent quotations and editorial typography.
    Allow opening quotation marks to hang outside the main text alignment where appropriate.
    Use hanging-punctuation or a suitable CSS fallback.
    Ensure the actual text aligns consistently with surrounding content.
    Additional quality requirements
    Beyond these 17 principles, ensure that:
    Every interactive element has appropriate hover, active, focus, disabled, and loading states.
    Empty states, error states, and success states are properly designed.
    Icons maintain consistent sizes, stroke weights, and alignment.
    Loading indicators and skeleton screens do not cause unnecessary layout shifts.
    The application meets WCAG 2.2 AA accessibility requirements wherever applicable.
    Responsive layouts are tested at 320px, 375px, 390px, 768px, 1024px, 1440px, and 1920px.
    Light and dark themes remain visually consistent, if supported.
    Existing branding and product identity are preserved.
    The interface feels refined without excessive gradients, animations, decorative elements, or unnecessary visual complexity.
    Execution instructions
    Inspect the repository and identify the existing technology stack, architecture, and design conventions.
    Audit all relevant pages and reusable components against the requirements above.
    Identify inconsistencies, accessibility issues, responsive layout problems, and visual defects.
    Create a prioritised implementation plan.
    Implement the improvements directly in the codebase, starting with shared components and global styles.
    Reuse existing dependencies wherever possible. Do not introduce unnecessary packages.
    Preserve existing business logic, authentication, API integrations, database operations, and application functionality.
    Use browser automation and screenshots, if available, to visually inspect the application before and after changes.
    Run the relevant build, lint, type-checking, and testing commands.
    Resolve any regressions introduced by your changes.
    Do not merely provide recommendations or code snippets. Implement the improvements directly.
    Do not unnecessarily rebuild the application, change its technology stack, remove existing features, or replace its established visual identity.
    Apply each principle where contextually appropriate rather than forcing every technique onto every component.
    Final deliverables
    After implementation, provide:
    A summary of the improvements made.
    A checklist showing the status of all 17 design principles.
    A list of modified files and components.
    Any remaining design or accessibility issues.
    Build and testing results.
    Before-and-after screenshots, where possible.
    The final result should be a polished, cohesive, accessible, responsive, high-performance application that feels intentionally crafted by an experienced product design and engineering team.
    Begin by inspecting the repository, then proceed with the audit and implementation.
