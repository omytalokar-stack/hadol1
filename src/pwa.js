export function registerPWA(installButton) {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error) => {
      console.error('Unable to register the offline app worker.', error);
    });
  }

  if (!installButton) return;
  let installPrompt = null;

  const hideInstallButton = () => {
    installButton.hidden = true;
    installPrompt = null;
  };

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
  });

  installButton.addEventListener('click', async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    installButton.disabled = true;
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') hideInstallButton();
    } catch (error) {
      console.error('Unable to start the app installation prompt.', error);
    } finally {
      installButton.disabled = false;
    }
  });

  window.addEventListener('appinstalled', hideInstallButton);
}
