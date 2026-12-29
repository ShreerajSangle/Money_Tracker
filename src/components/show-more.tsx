/** Only on a phone: brings in the cards marked `later` on the same board. A box to tick, so it works without scripts. */
export const ShowMore = ({ children }: { children: string }) => (
  <label className="button button-quiet has-checked:hidden md:hidden"><input type="checkbox" className="show-all sr-only" />{children}</label>
);
