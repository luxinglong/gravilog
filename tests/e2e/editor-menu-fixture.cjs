async function useDesktopMenuFixture(page) {
  await page.addInitScript(() => {
    window.gravilogEditorMenu = {
      async show(options) {
        window.editorMenuOptions = options;
        return window.editorMenuChoice?.(options) ?? null;
      },
    };
  });
}

module.exports = { useDesktopMenuFixture };
