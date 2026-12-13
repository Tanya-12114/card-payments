import { Rosette } from "./ui";

export function Welcome({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="welcome">
      <Rosette size={560} className="welcome-rosette" />
      <div className="welcome-copy">
        <h2>Start with an account</h2>
        <p>
          An account holds a credit line. Each authorization places a hold on it, capturing settles the hold into
          the balance, and a refund gives the money back. Holds that aren’t captured expire on their own.
        </p>
        <div className="welcome-actions">
          <button className="primary big" onClick={onCreate}>Create an account</button>
        </div>
      </div>
    </section>
  );
}
