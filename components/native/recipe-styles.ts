// The site's own visual recipe, written by the design stage and owned by the
// site's engineer from then on. PageRenderer links it in every page's <head>.
// The page's geometry is the platform's layout kit (app/frame.css); the site's
// look is this recipe and the styles its engineer writes. Rules that fetch,
// execute or cover the page are not allowed in it.
// It carries the whole of the site's stylesheet (app/globals.css) so every page
// the platform renders keeps the look its engineer wrote.
export const recipeStyles: string = `@import url("/__shipsite/static/globals.4c8cb70a0af5f4a1.css");`;
