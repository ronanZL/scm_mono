if (import.meta.env.MODE === 'demo') {
  void import('./demo');
} else {
  void import('./real/Main');
}
export {};
