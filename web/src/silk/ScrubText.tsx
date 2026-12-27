/**
 * A paragraph whose words light up one after another as its section is scrolled through
 * (FxSpot sets --p on the [data-progress] element). Screen readers get the plain text.
 */
export function ScrubText({ text, className = "" }: { text: string; className?: string }) {
  const words = text.split(" ");
  return (
    <p data-progress className={`ft-scrub ${className}`} style={{ ["--n" as string]: words.length }}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((w, i) => (
          <span key={i} style={{ ["--i" as string]: i }}>
            {w}{" "}
          </span>
        ))}
      </span>
    </p>
  );
}
