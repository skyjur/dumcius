export function App() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>Senovės graikų–lietuvių žodynas</h1>
      </header>

      <main className="app-main">
        <section className="home-placeholder">
          <h2>Senovės graikų–lietuvių žodynas</h2>
          <p>
            Paieškos sistema ir žodyno įrašų peržiūra ruošiama kitame žingsnyje.
          </p>
        </section>
      </main>

      <footer className="app-footer">
        Alternatyvi programėlė žodyno, prieinamo{' '}
        <a
          href="https://ekalba.lt/graiku-lietuviu-kalbu-zodynas/"
          target="_blank"
          rel="noreferrer"
        >
          ekalba.lt
        </a>
        , kurio originalą parengė Mindaugas Strockis, Inga Šedbaraitė ir kt.
        (VU Filologijos fakultetas).
      </footer>
    </div>
  );
}

export default App;
