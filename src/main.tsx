import { render } from 'preact';
import { useState } from 'preact/hooks';
function Hello() { const [n, setN] = useState(0); return <button onClick={() => setN(n + 1)}>hello {n}</button>; }
render(<Hello />, document.getElementById('ui')!);
