import '@testing-library/jest-dom';
import 'fake-indexeddb/auto';

// jsdom cannot draw. Without this every screen that asks whether 3D works prints a long warning.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
