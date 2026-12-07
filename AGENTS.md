# Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v58.0.0/ before writing any code.

# Copy: no AI slop

Every screen, page, card and chat line uses as few words as possible.

- No subtitles. A title is followed by the thing to do (a button, a field, the content), never by a sentence restating or selling it ("Get started with Noni in a minute.", "Sign in to your Noni account." are banned). Copy the owner wrote word for word, like the landing hero subtitle, stays.
- Titles are 2 to 4 plain words. Buttons say the action.
- No helper or reassurance lines ("It only takes a minute", "We'll handle the rest", "No credit card required") unless the owner asked for that exact line.
- Noni speaks as software that does things automatically, never as "we do it for you".
- No dashes as punctuation, no emoji, no hype words.

When in doubt, delete the line.

# Layout: no scrolling, ever

No page scrolls, on a laptop or on a phone. This is the owner's rule for every screen (2026-12-01: "no scrolling ever").

- When content does not fit one screen, split it: tabs, a switch that shows one thing at a time, steps, or paging. Never let the page or a panel inside it scroll.
- One step at a time. A flow shows the step in hand and its one action; the other steps are a strip, not a list of rows.
- Check every new or changed screen at 390x844 before calling it done. The site is also checked at about 1440x900 AND at a short laptop window, about 1210x600: that is the size the owner's own browser shows (2026-12-07, a screen that fit 900 tall scrolled there). Size a screen from the room it has (`100cqh`), never from its content. On the site the dashboard frame scrolls inside `.page-scroll`, so measure that, not the document.
- A chat transcript and a long table page instead of growing the screen.
