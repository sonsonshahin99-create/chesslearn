import { chooseMove } from './ai.js';
self.onmessage = ({ data }) => {
  try { self.postMessage({ id: data.id, result: chooseMove(data.fen, data.level) }); }
  catch (error) { self.postMessage({ id: data.id, error: String(error) }); }
};
