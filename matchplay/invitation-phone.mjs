export const phoneSetupInstructions = 'Use Chrome on Android or Safari on iPhone. To save the app to your Home Screen, open Chrome’s menu and choose Install. On iPhone, open Safari’s Share menu and choose Add to Home Screen.';

export function playerLinkInstructions(url) {
  return [`Join the event using this link ${url} to open the Golf Event Scorer app on your phone.`, phoneSetupInstructions];
}
