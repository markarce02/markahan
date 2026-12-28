// Studies camera pictures away from the screen thread.
import '../vendor/jsQR.js';
import { look, take, forget } from './scan-core.js';
onmessage = ({ data: d }) => {
  try {
    if (d.do === 'look') { const r = look(d.frame, d.w, d.h, { locked: d.locked, go: d.go, forms: d.forms, direct: false }); d.frame.close(); postMessage({ id: d.id, r }); }
    else if (d.do === 'take') { const r = take(d.fields, d.hasId); postMessage({ id: d.id, r }, [r.flat.data.buffer]); }
    else { forget(); postMessage({ id: d.id }); }
  } catch (e) { d.frame?.close(); postMessage({ id: d.id, error: String(e?.message || e) }); }
};
