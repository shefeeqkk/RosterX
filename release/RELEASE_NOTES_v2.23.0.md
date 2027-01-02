# RosterX v2.23.0 · Build 282

## Highlights
- **Options Command Search Bar**: Replaced the topbar and mobile engineer filter on `#dashSearchInput` / `#dashSearchInputMobile` with a fast, glow-free inline command dropdown across **Pages**, **Operations**, and **Tools & Settings**. Shows all options immediately on focus, adds a subtle `Ctrl K` shortcut hint, and supports full keyboard navigation (`↑` / `↓` / `Enter` / `Escape`).
- **Browser Autofill Hardening**: Blocked Edge/Chrome password manager autofill (`"admin"` / `"Saved passwords"` dropdown) on the command search inputs using `readonly`-until-focus, non-username field names, `autocomplete="off"`, `data-lpignore="true"`, and `data-1p-ignore="true"`, and isolated modal password inputs with explicit `autocomplete="current-password"` / `"new-password"` attributes.
- **Single Clear Button Fix**: Hid the browser's duplicate native search clear icon (`::-webkit-search-cancel-button` / `::-ms-clear`) so only RosterX's single custom clear button appears.
