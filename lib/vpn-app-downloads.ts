// Public vendor download URLs; never credentials or supplier pricing.
const APP_DOWNLOADS: Record<string, { name: string; url: string }> = {
  climax: {name: 'Climax VPN', url: 'https://climaxvpn.com/'},
  enova: {name: 'EnovaVPN', url: 'https://www.enovavpn.com/download'},
  worldvpn: {name: 'WorldVPN', url: 'https://worldvpn.net/download-vpn-application'},
  vpnresellers: {name: 'VPNresellers', url: 'https://www.vpnresellers.com/'},
  resellvpn: {name: 'Resell VPN', url: 'https://resellvpn.com/'},
  vpnhood: {name: 'VpnHood!', url: 'https://www.vpnhood.com/'},
};
export function supplierApp(id?: string | null) {
  return id && Object.prototype.hasOwnProperty.call(APP_DOWNLOADS, id) ? APP_DOWNLOADS[id] : undefined;
}
