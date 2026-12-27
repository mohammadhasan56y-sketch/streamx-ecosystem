# components/ui — admin UI kit

One component per file: `Modal`, `Confirm`, `Toggle`, `Badge`, `Empty`,
`Loading`, `SaveBtn`, `Toast` (toast + ToastHost), `icons`
(`I` icon set), plus `useResource` (admin resource hook)
and `saveTo` (honest save helper). `index.js` is the barrel — pages
import from `@/components/ui`. Add new primitives as their own file and
re-export them in `index.js`. No page/section logic belongs here.
