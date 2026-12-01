// Full-page loading state — renders in place of a page's entire body
// (below the Navbar and page-header, if the page has one) while its data is
// still in flight, instead of letting a query's default-empty value
// (`data = []`/`null` before it resolves) render as if it were real empty
// data.
//
// fullPage pins the circle to the middle of the viewport, for when nothing
// else is on the page yet: App's Suspense fallback (while a lazy page's code
// downloads) and each page's own first load. Both must use it, so the circle
// stays in exactly the same spot as one hands over to the other. Without it,
// the fallback (no page header) and the page (with one) put the circle about
// 20px apart. Loading states inside a panel (Insights' tables) leave it off.
const PageLoading = ({ fullPage = false }: { fullPage?: boolean }) => (
  <div className={`page-loading${fullPage ? " page-loading-full" : ""}`} role="status" aria-label="Loading">
    <div className="loading-circle" />
  </div>
);

export default PageLoading;
