// Photon Cloud settings for online play.
//
// Create a free "Realtime" application at https://dashboard.photonengine.com
// (Photon SDK: Realtime; the free plan allows 20 players online at once) and
// paste its App ID here. The App ID is not a secret: every Photon client ships
// it, the same way GST's Unity build contains its Fusion App ID.
// A Fusion App ID (like GST's) cannot be used here — the browser SDK needs a
// Realtime App ID. It can also be passed in the address: ?appid=...
export const PHOTON_APP_ID = '5578a8a8-9ba7-4057-84aa-9659c024cbb9';
export const PHOTON_REGION = 'eu';      // eu, us, asia, jp, ru, … (closest to the players)
export const APP_VERSION = 'ascii-wilds-1';
