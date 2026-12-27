import { useEffect, useState } from 'react';
import { LeakLab } from './pages/LeakLab';
import { Proof } from './pages/Proof';

// Two screens behind hash links: every anchor of Proof starts with `proof`, all others are Leak Lab.
const screenOf = () => (location.hash.startsWith('#proof') ? 'proof' : 'lab');

export function App() {
  const [screen, setScreen] = useState(screenOf);

  useEffect(() => {
    const onChange = () => setScreen(screenOf());
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);

  // The browser looks for the fragment before React has rendered the section it names.
  useEffect(() => {
    const target = document.getElementById(location.hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [screen]);

  return (
    <>
      <header className="site">
        <p className="wordmark">Canary Leak Gate</p>
        <nav aria-label="Screens">
          <a href="#" aria-current={screen === 'lab' ? 'page' : undefined}>
            Leak Lab
          </a>
          <a href="#proof" aria-current={screen === 'proof' ? 'page' : undefined}>
            Proof
          </a>
        </nav>
      </header>
      {screen === 'lab' ? <LeakLab /> : <Proof />}
    </>
  );
}
