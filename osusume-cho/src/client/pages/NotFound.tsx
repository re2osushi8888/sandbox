export function NotFound({ title = "このページは開けませんでした" }: { title?: string }) {
  return (
    <div className="gate">
      <div className="gate-card">
        <div className="gate-emoji" aria-hidden="true">
          🍃
        </div>
        <h1>{title}</h1>
        <p>リンクをもう一度確かめるか、送ってくれた人に聞いてみてください。</p>
      </div>
    </div>
  );
}
