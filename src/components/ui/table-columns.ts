/**
 * Hides a table column on screens narrower than an Ant Design breakpoint (sm 576px, md 768px,
 * lg 992px), using CSS (globals.css) rather than the column's `responsive` option.
 *
 * Why: `responsive` is worked out in JavaScript. The server cannot know the screen size, so it
 * leaves those columns out of the HTML and they pop in when the page hydrates, squeezing the
 * other columns sideways (a visible jump on every desktop table). With CSS the server and the
 * browser render the same columns and the media query decides what shows, before first paint.
 */
export const hideBelow = (breakpoint: "sm" | "md" | "lg") => ({
  className: `gh-hide-below-${breakpoint}`,
});
