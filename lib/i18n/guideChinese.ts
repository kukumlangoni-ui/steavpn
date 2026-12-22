import type { Locale } from './config';

/**
 * Chinese translation bridge for legacy guide content.
 *
 * Most of STEA VPN already uses the normal dictionary based i18n system.
 * Older setup guides contain English data objects directly in their page
 * components. This bridge localizes those objects without duplicating their
 * URLs, icons, commands or layout.
 */

const currentClientCopy: Record<string, string> = {
  "Clash Lite is the recommended client for iPhone and iPad. It is available on the App Store and supports subscription links directly.": "Clash Lite 是 iPhone 和 iPad 推荐的客户端，可在 App Store 下载，支持直接导入订阅链接。",
  "Open the App Store": "打开 App Store",
  "Open the App Store on your iPhone or iPad. Tap the search icon at the bottom and type \"Clash Lite\".": "在 iPhone 或 iPad 上打开 App Store，点击底部搜索图标，输入“Clash Lite”。",
  "Install Clash Lite": "安装 Clash Lite",
  "Tap \"Get\" next to Clash Lite to download and install it. Wait for the install to finish.": "点击 Clash Lite 旁的“获取”进行下载并安装，等待安装完成。",
  "Open Clash Lite": "打开 Clash Lite",
  "Find Clash Lite on your home screen and tap to open it. You will see an empty profile list.": "在主屏幕找到 Clash Lite 并打开，您将看到空白的配置列表。",
  "Add your subscription": "添加订阅",
  "Tap the \"+\" icon at the top right of the screen. Choose \"Add from URL\". Paste the subscription link we sent you and tap \"Save\".": "点击屏幕右上角“+”，选择“Add from URL”，粘贴我们发送的订阅链接并点击“Save”。",
  "Activate the profile": "激活配置",
  "Your subscription now appears in the list. Tap it once to select it. The toggle at the top turns green when connected.": "订阅将出现在列表中，点击选中；连接后顶部开关会变为绿色。",
  "Allow the VPN connection": "允许 VPN 连接",
  "iOS will ask permission to add a VPN configuration. Tap \"Allow\" and enter your passcode if prompted. A VPN icon appears at the top of your screen.": "iOS 将请求添加 VPN 配置的权限。点击“允许”，如有提示请输入密码。屏幕顶部会出现 VPN 图标。",
  "You are connected": "连接成功",
  "Open Safari or any app. Your traffic is now going through STEA VPN. To disconnect, open Clash Lite and tap the toggle again.": "打开 Safari 或任意应用。网络流量将通过 STEA VPN。如需断开，打开 Clash Lite 再次点击开关。",
  "FlClash is a modern Clash client for Android. Download the APK directly and install it on your phone.": "FlClash 是 Android 的现代 Clash 客户端，请直接下载 APK 并在手机上安装。",
  "Download the APK": "下载 APK",
  "Open the download link on your Android phone in any browser. Tap \"Local Download\" and make sure Android is selected at the top.": "在 Android 手机浏览器打开下载链接，点击“Local Download”，确认顶部选择 Android。",
  "Open your downloads": "打开下载列表",
  "Tap the popup details message, or open your browser downloads list, to see the APK that is downloading.": "点击弹出的下载详情，或打开浏览器下载列表，查看正在下载的 APK。",
  "Wait for the download": "等待下载完成",
  "Wait until the download finishes completely before you open the file.": "请等待下载完全结束后再打开文件。",
  "Allow the installation": "允许安装",
  "When prompted, allow your browser to install unknown apps, then confirm the installation.": "出现提示时，允许浏览器安装未知来源应用，再确认安装。",
  "Open FlClash": "打开 FlClash",
  "Open the app and tap \"+\" to add a profile.": "打开应用并点击“+”添加配置。",
  "Copy your subscription link": "复制订阅链接",
  "Before this step, copy the subscription link from your STEA dashboard. Then tap the \"URL\" button here.": "先从 STEA 控制面板复制订阅链接，然后点击此处的“URL”按钮。",
  "Paste the link": "粘贴链接",
  "After tapping the URL button you will see an empty box. Paste the subscription link into it.": "点击 URL 按钮后会显示空白输入框，将订阅链接粘贴进去。",
  "Import the profile": "导入配置",
  "Save the profile. You are now connected to the VPN.": "保存配置，即可连接 VPN。",
  "Choose a server": "选择服务器",
  "Open the \"PROX\" menu to choose any server you want. You are already connected to the server you pick there.": "打开“PROX”菜单选择服务器，即可连接所选服务器。",
  "Clash Verge Rev is the desktop client for Mac. Choose the Apple Silicon (M-series) build for modern Macs, or Intel for older Macs.": "Clash Verge Rev 是 Mac 桌面客户端。较新的 Mac 请选择 Apple Silicon（M 系列）版本，较旧的 Mac 请选择 Intel 版本。",
  "Download Clash Verge Rev": "下载 Clash Verge Rev",
  "Open the download page. Choose \"Apple Silicon\" if your Mac has an M-series chip, or \"Intel\" if it is an older Mac. Check About This Mac if unsure.": "打开下载页面。如果 Mac 使用 M 系列芯片，请选择“Apple Silicon”；旧款请选择“Intel”。不确定时请查看“关于本机”。",
  "Install the app": "安装应用",
  "Open the downloaded .dmg file and drag Clash Verge Rev into your Applications folder. Eject the disk image afterwards.": "打开下载的 .dmg 文件，将 Clash Verge Rev 拖入“应用程序”文件夹，然后推出磁盘映像。",
  "Open Clash Verge Rev": "打开 Clash Verge Rev",
  "Open Launchpad or Finder → Applications, and click Clash Verge Rev. If macOS warns that the app is from an unidentified developer, right-click the app and choose \"Open\".": "打开启动台或访达 → 应用程序，点击 Clash Verge Rev。如果 macOS 提示开发者身份不明，请右键点击应用并选择“打开”。",
  "Go to Profiles": "进入配置",
  "In the left sidebar, click \"Profiles\". This is where your subscription will appear.": "点击左侧栏的“Profiles”，您的订阅将在这里显示。",
  "Click \"New\" at the top right. Choose \"Import from URL\". Paste the subscription link we sent you and click \"Import\".": "点击右上角“New”，选择“Import from URL”，粘贴我们提供的订阅链接并点击“Import”。",
  "Click on your new profile in the list to activate it. The card highlights when active.": "点击列表中的新配置即可激活，激活后卡片会高亮显示。",
  "Turn on the proxy": "开启代理",
  "Go back to \"Home\" in the sidebar. Click the \"Tun Mode\" toggle to turn on system-wide VPN. macOS will ask for your password — enter it.": "返回侧栏的“Home”，点击“Tun Mode”开关启用系统级 VPN。macOS 将要求输入密码。",
  "The toggle turns green and shows \"Connected\". All your Mac traffic is now going through STEA VPN.": "开关变绿并显示“Connected”，此时 Mac 网络流量将通过 STEA VPN。",
  "Clash Verge Rev is the desktop client for Windows. Download the x64 installer for most PCs, or ARM64 if you have a Windows on ARM device.": "Clash Verge Rev 是 Windows 桌面客户端。大多数电脑请选择 x64 安装程序，Windows ARM 设备请选择 ARM64。",
  "Open the download page. Choose the \"x64\" installer if you have a standard Windows PC, or \"ARM64\" if you are not sure check Settings → System → About → System type.": "打开下载页面。普通 Windows 电脑请选择“x64”，ARM 设备请选择“ARM64”。如不确定，请查看设置 → 系统 → 关于 → 系统类型。",
  "Run the installer": "运行安装程序",
  "Find the downloaded .exe file in your Downloads folder and double-click it. Windows may show a warning — click \"More info\", then \"Run anyway\".": "在下载文件夹中找到下载的 .exe 文件并双击。Windows 可能显示警告，点击“更多信息”后选择“仍要运行”。",
  "Follow the installer prompts. Choose the default install location and click \"Install\". The app will launch when finished.": "按照安装提示操作，选择默认安装位置并点击“Install”，完成后应用将启动。",
  "Go back to \"Home\" in the sidebar. Click the \"Tun Mode\" toggle to turn on system-wide VPN. Windows will ask for permission — click \"Yes\".": "返回侧栏“Home”，点击“Tun Mode”开关启用系统级 VPN。Windows 请求权限时点击“是”。",
  "The toggle turns green and shows \"Connected\". All your PC traffic is now going through STEA VPN.": "开关变绿并显示“Connected”，此时电脑网络流量将通过 STEA VPN。",
  "Clash Verge Rev is the desktop client for Linux. It is available as a .deb package for Debian and Ubuntu, an .rpm package for Fedora, and an AppImage for other distributions.": "Clash Verge Rev 是 Linux 桌面客户端。Debian 和 Ubuntu 使用 .deb 安装包，Fedora 使用 .rpm，其他发行版可使用 AppImage。",
  "Open the download page and choose Linux. Pick the .deb package for Debian or Ubuntu, the .rpm package for Fedora, or the AppImage for other distributions.": "打开下载页面选择 Linux，Debian 或 Ubuntu 请选择 .deb，Fedora 请选择 .rpm，其他发行版请选择 AppImage。",
  "Debian/Ubuntu: double-click the .deb file, or run sudo apt install ./clash-verge-rev_*.deb in a terminal. Fedora: run sudo dnf install ./clash-verge-rev-*.rpm. AppImage: right-click the file → Properties → Permissions → allow executing, then double-click it.": "Debian/Ubuntu：双击 .deb 文件，或在终端运行 sudo apt install ./clash-verge-rev_*.deb。Fedora：运行 sudo dnf install ./clash-verge-rev-*.rpm。AppImage：右键文件 → 属性 → 权限 → 允许执行，再双击打开。",
  "Open Clash Verge Rev from your applications menu, or run the AppImage file.": "从应用菜单打开 Clash Verge Rev，或运行 AppImage 文件。",
  "Go back to \"Home\" in the sidebar. Click the \"Tun Mode\" toggle to turn on system-wide VPN. Linux will ask for your administrator password — enter it.": "返回侧栏“Home”，点击“Tun Mode”开关启用系统级 VPN。Linux 会要求输入管理员密码。",
  "The toggle turns green and shows \"Connected\". All your Linux traffic is now going through STEA VPN.": "开关变绿并显示“Connected”，此时 Linux 网络流量将通过 STEA VPN。",
  "Your STEA VPN access is active": "您的 STEA VPN 访问权限已激活",
  "Your subscription link is copied from the dashboard": "已从控制面板复制订阅链接",
  "Install from the App Store and add your subscription.": "从 App Store 安装并添加订阅。",
  "Download the APK and import your subscription link.": "下载 APK 并导入订阅链接。",
  "Run the EXE installer and turn on Tun Mode.": "运行 EXE 安装程序并开启 Tun Mode。",
  "Install the DMG and turn on Tun Mode.": "安装 DMG 并开启 Tun Mode。",
  "Use the deb, rpm, or AppImage package.": "使用 deb、rpm 或 AppImage 安装包。",
  "Your subscription link and app profile are private VPN credentials. Do not share them with anyone.": "订阅链接和应用配置属于私人 VPN 凭据，请勿与任何人共享。"
};

const ZH: Record<string, string> = {
  // ---------------------------------------------------------
  // Guide index
  // ---------------------------------------------------------
  'iPhone / iPad': 'iPhone / iPad',
  'Android': 'Android',
  'Windows': 'Windows',
  'Mac': 'Mac',
  'Linux': 'Linux',

  'Scan your QR code and connect.':
    '扫描二维码并连接。',

  'Use your QR code or config file.':
    '使用二维码或配置文件完成连接。',

  'Import your config and turn it on.':
    '导入配置文件并开启 VPN。',

  'Install, import, and connect.':
    '安装、导入配置并连接。',

  'Run WireGuard with your STEA config.':
    '使用您的 STEA 配置运行 WireGuard。',

  'Set up STEA VPN':
    '设置 STEA VPN',

  'Pick your device. Follow five short steps.':
    '选择您的设备，然后按照五个简单步骤完成设置。',

  'Setup':
    '设置',

  'WireGuard app icon':
    'WireGuard 应用图标',

  // ---------------------------------------------------------
  // Guide section + hero headings
  // ---------------------------------------------------------
  'Secure access on your devices.':
    '在您的设备上安全连接。',

  'Install the official WireGuard app, add your STEA VPN configuration, and connect in minutes.':
    '安装 WireGuard 官方应用，导入您的 STEA VPN 配置，几分钟内即可连接。',

  'STEA VPN SETUP':
    'STEA VPN 设置',

  'Secure connection':
    '安全连接',

  'Set up on':
    '在以下设备设置',

  'Desktop':
    '电脑',

  'Set up on iPhone':
    '在 iPhone 上设置',

  'Set up on Android':
    '在 Android 上设置',

  'Set up on Desktop':
    '在电脑上设置',

  'Get STEA VPN':
    '获取 STEA VPN',

  'Setup Guide':
    '设置指南',

  'Setup guide':
    '设置指南',

  'WireGuard Ready':
    'WireGuard 已就绪',

  'CONNECTED':
    '已连接',

  'Protected':
    '已保护',

  'Secure':
    '安全',

  // ---------------------------------------------------------
  // Homepage guide teaser cards (3 steps + 5 devices + CTA)
  // ---------------------------------------------------------
  'Set up STEA VPN with':
    '使用以下方式设置 STEA VPN',

  'Install the official WireGuard app, then use the QR code or configuration file from your STEA account.':
    '安装 WireGuard 官方应用，然后使用 STEA 账户中的二维码或配置文件完成设置。',

  'View all device guides':
    '查看全部设备教程',

  'Open setup':
    '打开教程',

  'Best when setting up on this device.':
    '适合在当前设备上进行设置时使用。',

  'Best when WireGuard is on another device.':
    '适合当 WireGuard 在另一台设备上运行时使用。',

  'Open the WireGuard setup guide.':
    '打开 WireGuard 设置教程。',

  'Use the official WireGuard app for your device.':
    '使用适用于您设备的 WireGuard 官方应用。',

  'Add STEA access':
    '添加 STEA VPN 访问方式',

  'Scan your QR code or import your .conf from the dashboard.':
    '扫描二维码，或从控制面板导入您的 .conf 配置文件。',

  'Turn the tunnel on and verify your VPN connection.':
    '开启 VPN 隧道，并验证您的 VPN 连接状态。',

  'iPhone & iPad':
    'iPhone 与 iPad',

  'Scan your STEA QR code.':
    '扫描您的 STEA 二维码。',

  'Import your STEA .conf file.':
    '导入您的 STEA .conf 配置文件。',

  'Use the official wg-quick flow.':
    '使用官方的 wg-quick 流程。',

  'Your WireGuard QR code and configuration file are private VPN credentials. Do not share them.':
    '您的 WireGuard 二维码与配置文件属于私密 VPN 凭证，请勿分享给他人。',

  'All guides':
    '全部教程',

  'Before you start':
    '开始之前',

  'Need Help?':
    '需要帮助？',

  'We respond within 24 hours — usually much faster.':
    '我们会在 24 小时内回复您 — 通常会更快。',

  '← Back to Setup Guide overview':
    '← 返回设置指南总览',

  'Guide Home':
    '教程首页',

  'How to connect with':
    '如何通过以下方式连接',

  'What You Need':
    '准备事项',

  'Device Compatibility':
    '设备兼容性',

  'Device':
    '设备',

  'Cost':
    '费用',

  'Why':
    '为什么选择',

  'If you are viewing this page on your phone, copy your link from the dashboard and then tap the custom URL scheme below to launch the app directly.':
    '如果您正在手机上浏览本页面，请先从控制面板复制您的订阅链接，然后点击下方的自定义 URL 方案直接启动应用。',

  'Copy scheme':
    '复制方案',

  'Copied':
    '已复制',

  'Copy':
    '复制',

  'Approved users can always download the latest clients from their dashboard.':
    '审核通过的用户可随时在控制面板中下载最新版本的客户端。',

  "We respond within 24 hours — usually much faster. 7-day no-questions refund if you can't get connected.":
    '我们会在 24 小时内回复您 — 通常会更快。若始终无法连接，7 天内无理由退款。',

  // ---------------------------------------------------------
  // Support section customer-facing UI
  // ---------------------------------------------------------
  'Quick Contact':
    '快速联系',

  'Fast':
    '快速响应',

  'Fastest replies during business hours · GMT+8':
    '工作日期间回复最快 · 时区 GMT+8',

  'Send us a message':
    '给我们留言',

  "Tell us what you need and choose how you'd like us to reply.":
    '请告诉我们您的需求，并选择希望我们使用的回复方式。',

  // ---------------------------------------------------------
  // Shared guide UI
  // ---------------------------------------------------------
  'Install WireGuard':
    '安装 WireGuard',

  'Download WireGuard':
    '下载 WireGuard',

  'Official WireGuard app':
    'WireGuard 官方应用',

  'Get your STEA VPN config':
    '获取 STEA VPN 配置',

  'Get STEA VPN Config':
    '获取 STEA VPN 配置',

  'Get your STEA config':
    '获取 STEA 配置',

  'Import Configuration':
    '导入配置',

  'Import Config':
    '导入配置',

  'Import STEA VPN':
    '导入 STEA VPN',

  'Connect STEA VPN':
    '连接 STEA VPN',

  'Confirm Connected':
    '确认已连接',

  'Common Issues':
    '常见问题',

  'Recommended':
    '推荐',

  'What you need':
    '准备事项',

  'Download Source':
    '下载来源',

  // ---------------------------------------------------------
  // General requirements
  // ---------------------------------------------------------
  'Your STEA VPN account is approved':
    '您的 STEA VPN 账户已审核通过',

  'Your STEA VPN config file is ready':
    '您的 STEA VPN 配置文件已准备好',

  'Your STEA VPN QR code is ready':
    '您的 STEA VPN 二维码已准备好',

  'Your STEA VPN QR code or config file is ready':
    '您的 STEA VPN 二维码或配置文件已准备好',

  // ---------------------------------------------------------
  // Platform titles
  // ---------------------------------------------------------
  'Windows Setup':
    'Windows 设置',

  'Mac Setup':
    'Mac 设置',

  'Android Setup':
    'Android 设置',

  'iPhone / iPad Setup':
    'iPhone / iPad 设置',

  'Linux Setup':
    'Linux 设置',

  'macOS 11 Big Sur or newer':
    'macOS 11 Big Sur 或更高版本',

  'Ubuntu · Debian · Desktop + Server':
    'Ubuntu · Debian · 桌面版 + 服务器',

  // ---------------------------------------------------------
  // Download labels
  // ---------------------------------------------------------
  'WireGuard for Windows':
    'Windows 版 WireGuard',

  'Download WireGuard for Windows':
    '下载 Windows 版 WireGuard',

  'WireGuard for macOS':
    'macOS 版 WireGuard',

  'WireGuard for Android':
    'Android 版 WireGuard',

  'Install WireGuard (Google Play)':
    '安装 WireGuard（Google Play）',

  'WireGuard for iOS':
    'iOS 版 WireGuard',

  'Get WireGuard (App Store)':
    '获取 WireGuard（App Store）',

  'WireGuard for Linux':
    'Linux 版 WireGuard',

  'Official installer':
    '官方安装程序',

  'Official install docs':
    '官方安装文档',

  'Free':
    '免费',

  // ---------------------------------------------------------
  // Install
  // ---------------------------------------------------------
  'Install WireGuard for Windows.':
    '安装 Windows 版 WireGuard。',

  'Download the official installer.':
    '下载官方安装程序。',

  'Run it and accept the default options.':
    '运行安装程序并使用默认选项完成安装。',

  'Install WireGuard from the Mac App Store.':
    '从 Mac App Store 安装 WireGuard。',

  'Open the App Store.':
    '打开 App Store。',

  'Install WireGuard by WireGuard Development Team.':
    '安装由 WireGuard Development Team 发布的 WireGuard。',

  'Install WireGuard from Google Play.':
    '从 Google Play 安装 WireGuard。',

  'Open Google Play.':
    '打开 Google Play。',

  'Install WireGuard from the App Store.':
    '从 App Store 安装 WireGuard。',

  'Install WireGuard.':
    '安装 WireGuard。',

  'Open Terminal.':
    '打开终端。',

  // ---------------------------------------------------------
  // Get config
  // ---------------------------------------------------------
  'Download your STEA VPN config.':
    '下载您的 STEA VPN 配置文件。',

  'Open your STEA dashboard.':
    '打开 STEA VPN 控制面板。',

  'Go to My Subscription.':
    '进入“我的订阅”。',

  'Click Download Config.':
    '点击“下载配置”。',

  'Tap Show QR Code.':
    '点击“显示二维码”。',

  'Tap Show QR Code if using another screen.':
    '如果使用另一台设备显示二维码，请点击“显示二维码”。',

  'Tap Download Config if setting up on this phone.':
    '如果正在当前手机上设置，请点击“下载配置”。',

  // ---------------------------------------------------------
  // Import
  // ---------------------------------------------------------
  'Import the config in WireGuard.':
    '在 WireGuard 中导入配置。',

  'Open WireGuard from the Start menu.':
    '从开始菜单打开 WireGuard。',

  'Open WireGuard from Applications.':
    '从“应用程序”中打开 WireGuard。',

  'Click Import tunnel(s) from file.':
    '点击“从文件导入隧道”。',

  'Select your STEA .conf file and allow the VPN profile.':
    '选择您的 STEA .conf 文件，并允许添加 VPN 配置。',

  'Select your STEA .conf file.':
    '选择您的 STEA .conf 配置文件。',

  'Turn VPN On':
    '开启 VPN 连接',

  'Import STEA VPN in WireGuard.':
    '在 WireGuard 中导入 STEA VPN。',

  'Open WireGuard and tap +.':
    '打开 WireGuard，然后点击 +。',

  'Choose Scan from QR code or Import from file.':
    '选择“扫描二维码”或“从文件导入”。',

  'Save the tunnel when WireGuard asks.':
    'WireGuard 提示时保存该隧道。',

  'Import the QR code in WireGuard.':
    '在 WireGuard 中导入二维码。',

  'Tap + in WireGuard.':
    '在 WireGuard 中点击 +。',

  'Choose Create from QR code.':
    '选择“从二维码创建”。',

  'Scan your STEA QR code and save.':
    '扫描您的 STEA 二维码并保存。',

  'Move the config into WireGuard.':
    '将配置文件移动到 WireGuard 配置目录。',

  // ---------------------------------------------------------
  // Connect
  // ---------------------------------------------------------
  'Turn STEA VPN on.':
    '开启 STEA VPN。',

  'Select the STEA VPN tunnel.':
    '选择 STEA VPN 隧道。',

  'Toggle the STEA VPN switch to ON.':
    '将 STEA VPN 开关切换为开启。',

  'Click Activate or Connect.':
    '点击“Activate”或“Connect”进行连接。',

  'Tap OK if Android asks for VPN permission.':
    '如果 Android 请求 VPN 权限，请点击“确定”。',

  'Tap Allow if iOS asks for permission.':
    '如果 iOS 请求权限，请点击“允许”。',

  // ---------------------------------------------------------
  // Verify
  // ---------------------------------------------------------
  'Confirm it is connected.':
    '确认 VPN 已成功连接。',

  'WireGuard should show Active. You can also open https://whatismyip.com to check your new IP.':
    'WireGuard 应显示为 Active。您也可以打开 https://whatismyip.com 检查新的 IP 地址。',

  'Look for Connected in WireGuard. You can also open https://whatismyip.com to check your new IP.':
    '确认 WireGuard 显示 Connected。您也可以打开 https://whatismyip.com 检查新的 IP 地址。',

  'Look for the Android VPN indicator. You can also open https://whatismyip.com to check your new IP.':
    '查看 Android 状态栏中的 VPN 标志。您也可以打开 https://whatismyip.com 检查新的 IP 地址。',

  'Look for the VPN icon in the status bar. You can also open https://whatismyip.com to check your new IP.':
    '查看状态栏中的 VPN 图标。您也可以打开 https://whatismyip.com 检查新的 IP 地址。',

  'Run: sudo wg show. You can also run: curl https://api.ipify.org to check your new IP.':
    '运行：sudo wg show。您也可以运行：curl https://api.ipify.org 检查新的 IP 地址。',

  // ---------------------------------------------------------
  // Windows troubleshooting
  // ---------------------------------------------------------
  'Tunnel fails to connect.':
    '隧道无法连接。',

  'Exit WireGuard, open it again, and connect once more. If it still fails, download a fresh config.':
    '退出 WireGuard，重新打开后再次连接。如果仍然失败，请重新下载最新配置文件。',

  'No internet after connecting.':
    '连接后无法访问互联网。',

  'Windows SmartScreen blocks the installer.':
    'Windows SmartScreen 阻止安装程序。',

  'Click More info, then Run anyway. Use only the official WireGuard download button on this page.':
    '点击“更多信息”，然后选择“仍要运行”。请仅使用本页面提供的 WireGuard 官方下载链接。',

  // ---------------------------------------------------------
  // macOS troubleshooting
  // ---------------------------------------------------------
  'macOS says the config is invalid on import.':
    'macOS 提示导入的配置无效。',

  'Download the config again. Make sure the file name ends in .conf.':
    '重新下载配置，并确认文件名以 .conf 结尾。',

  'Toggle flips back to Off immediately.':
    '开关开启后立即自动关闭。',

  'Restart your Mac, then turn STEA VPN on again. If needed, delete the tunnel and import the config again.':
    '重新启动 Mac，然后再次开启 STEA VPN。如有需要，请删除隧道并重新导入配置。',

  'Turn STEA VPN off and on once. If it continues, re-import a fresh config from your dashboard.':
    '关闭 STEA VPN 后重新开启。如果问题仍然存在，请从控制面板重新下载并导入最新配置。',

  // ---------------------------------------------------------
  // Android troubleshooting
  // ---------------------------------------------------------
  'QR scan fails.':
    '二维码扫描失败。',

  'Turn up screen brightness and hold the phone farther back. You can use Download Config instead.':
    '提高屏幕亮度并将手机稍微拿远一些。您也可以改用“下载配置”。',

  'Import from file fails.':
    '从文件导入失败。',

  'Make sure the file ends in .conf. Download it again from your STEA dashboard if needed.':
    '确认文件以 .conf 结尾。如有需要，请从 STEA VPN 控制面板重新下载。',

  'Turn the tunnel off and on once. If it still fails, re-download your config and import it again.':
    '关闭隧道后重新开启。如果仍然失败，请重新下载配置并再次导入。',

  // ---------------------------------------------------------
  // iOS troubleshooting
  // ---------------------------------------------------------
  'Turn up screen brightness and hold the camera farther back. If needed, show the QR code on another device.':
    '提高屏幕亮度并将摄像头稍微拿远。如果需要，可在另一台设备上显示二维码后再扫描。',

  'VPN turns off by itself.':
    'VPN 自动断开。',

  'Restart your iPhone, then turn STEA VPN on again. If it still fails, delete the tunnel and scan the QR code again.':
    '重新启动 iPhone，然后再次开启 STEA VPN。如果仍然失败，请删除隧道并重新扫描二维码。',

  'Apps still show the old region.':
    '应用仍然显示旧地区。',

  'Close and reopen the app after connecting. Some apps cache your old location.':
    '连接 VPN 后关闭并重新打开应用。部分应用会缓存之前的地区信息。',

  // ---------------------------------------------------------
  // Linux troubleshooting
  // ---------------------------------------------------------
  '"Permission denied" when running wg-quick.':
    '运行 wg-quick 时出现“Permission denied”。',

  'Run the command with sudo: sudo wg-quick up stea-vpn.':
    '使用 sudo 运行命令：sudo wg-quick up stea-vpn。',

  'curl still shows my real IP after connecting.':
    '连接后 curl 仍显示真实 IP。',

  'Run sudo wg show and look for latest handshake. If it is missing, turn the tunnel off and on again.':
    '运行 sudo wg show 并检查 latest handshake。如果没有握手记录，请关闭隧道后重新开启。',

  '"Interface or address not found" or resolvconf errors.':
    '出现“Interface or address not found”或 resolvconf 错误。',

  'Install the helper package: sudo apt install -y openresolv resolvconf. Then run sudo wg-quick up stea-vpn again.':
    '安装辅助软件包：sudo apt install -y openresolv resolvconf，然后再次运行 sudo wg-quick up stea-vpn。',

  // ---------------------------------------------------------
  // Other customer UI text caught by the audit
  // ---------------------------------------------------------
  // (WireGuard tunnel-naming guidance notes — added in final polish)
  "If WireGuard asks for a tunnel name, enter any simple name you will recognize, for example 'STEA VPN' or 'STEA VPN – Europe'. This name is only a label on your device and does not change your VPN connection.":
    "如果 WireGuard 要求填写隧道名称，请输入任意便于您识别的名称，例如“STEA VPN”或“STEA VPN – 欧洲”。该名称仅作为设备上的标签，不会影响 VPN 实际连接。",

  'If a name field appears after scanning the QR code or importing the file, type a simple name such as STEA VPN, then tap Save or Create. This label is only shown on your device and does not affect your VPN connection.':
    '扫描二维码或导入文件后，如果出现名称输入框，请填写一个简单的名称（例如 STEA VPN），然后点击“保存”或“创建”。该标签仅在您的设备中显示，不影响 VPN 实际连接。',

  'If a name field appears after scanning the QR code, type a simple name such as STEA VPN, then tap Save or Create. This label is only shown on your device and does not affect your VPN connection.':
    '扫描二维码后，如果出现名称输入框，请填写一个简单的名称（例如 STEA VPN），然后点击“保存”或“创建”。该标签仅在您的设备中显示，不影响 VPN 实际连接。',

  "The file name (stea-vpn.conf) is the tunnel label used by wg-quick. You can rename it to any simple name you will recognize, for example 'stea-europe.conf' — just use the same name when running wg-quick up <name>.":
    "文件名（stea-vpn.conf）就是 wg-quick 使用的隧道标签。您可以将其重命名为任意便于识别的名称，例如“stea-europe.conf”——只需在运行 wg-quick up <名称> 时使用相同的名称即可。",
  'Opening your account…':
    '正在打开您的账户…',

  'PAYMENT UNDER REVIEW':
    '付款审核中',

  'Preferred language':
    '首选语言',

  'Connection secured':
    '连接已保护',

  'Secure, private and reliable internet access powered by STEA.':
    '由 STEA 提供支持的安全、私密且可靠的互联网访问。',

  'Servers':
    '服务器',

  'Pricing':
    '套餐价格',

  'Guide':
    '使用指南',

  'Support':
    '技术支持',

  'Built by':
    '开发者',

  'Privacy':
    '隐私政策',

  'Terms':
    '服务条款',

  'All rights reserved.':
    '保留所有权利。',

  // ---------------------------------------------------------
  // Missing guide instructional UI headings (final audit)
  // ---------------------------------------------------------
  'Get Your STEA VPN QR/Config':
    '获取您的 STEA VPN 二维码/配置文件',

  'Get Your STEA VPN Config':
    '获取您的 STEA VPN 配置文件',

  'Get STEA VPN QR/Config':
    '获取 STEA VPN 二维码/配置文件',

  'Import It':
    '导入配置',

  'Import configuration':
    '导入配置文件',

  'Import config':
    '导入配置',

  'Turn the tunnel on':
    '开启 VPN 连接',

  'Open your STEA VPN dashboard':
    '打开 STEA VPN 控制面板',

  'My Subscription':
    '我的订阅',

  'Download Config':
    '下载配置',

  'Download config':
    '下载配置',

  'Show QR':
    '显示二维码',

  'Show QR Code':
    '显示二维码',

  'Scan QR Code':
    '扫描二维码',

  'Scan QR':
    '扫描二维码',

  'Connection successful':
    '连接成功',

  'Troubleshooting':
    '故障排查',

  'Try another server':
    '尝试其他服务器',

  'Contact Support':
    '联系客服',

  'Get Your QR/Config':
    '获取您的二维码/配置文件',

  'Install':
    '安装',

  'Import':
    '导入',

  'Connect':
    '连接',

  'Verify':
    '验证连接',
};

export function localizeGuideText(
  value: string,
  locale: Locale
): string {
  if (locale !== 'zh-CN') return value;
  return currentClientCopy[value] || ZH[value] || value;
}

function translateStep<T extends Record<string, any>>(
  step: T,
  locale: Locale
): T {
  return {
    ...step,
    title:
      typeof step.title === 'string'
        ? localizeGuideText(step.title, locale)
        : step.title,

    body:
      typeof step.body === 'string'
        ? localizeGuideText(step.body, locale)
        : step.body,

    bullets:
      Array.isArray(step.bullets)
        ? step.bullets.map((value: unknown) =>
            typeof value === 'string'
              ? localizeGuideText(value, locale)
              : value
          )
        : step.bullets,

    note:
      typeof step.note === 'string'
        ? localizeGuideText(step.note, locale)
        : step.note,
  };
}

export function localizeDeviceGuideData<T extends Record<string, any>>(
  data: T,
  locale: Locale
): T {
  if (locale !== 'zh-CN') return data;

  const translate = (value: unknown) =>
    typeof value === 'string'
      ? localizeGuideText(value, locale)
      : value;

  return {
    ...data,

    name: translate(data.name),
    platform: translate(data.platform),
    recommended: translate(data.recommended),

    whatYouNeed:
      Array.isArray(data.whatYouNeed)
        ? data.whatYouNeed.map(translate)
        : data.whatYouNeed,

    downloadButtons:
      Array.isArray(data.downloadButtons)
        ? data.downloadButtons.map((button: Record<string, any>) => ({
            ...button,
            label: translate(button.label),
            note: translate(button.note)
          }))
        : data.downloadButtons,

    install:
      Array.isArray(data.install)
        ? data.install.map((item: Record<string, any>) =>
            translateStep(item, locale)
          )
        : data.install,

    getConfigSteps:
      Array.isArray(data.getConfigSteps)
        ? data.getConfigSteps.map((item: Record<string, any>) =>
            translateStep(item, locale)
          )
        : data.getConfigSteps,

    importSteps:
      Array.isArray(data.importSteps)
        ? data.importSteps.map((item: Record<string, any>) =>
            translateStep(item, locale)
          )
        : data.importSteps,

    connectSteps:
      Array.isArray(data.connectSteps)
        ? data.connectSteps.map((item: Record<string, any>) =>
            translateStep(item, locale)
          )
        : data.connectSteps,

    verifySteps:
      Array.isArray(data.verifySteps)
        ? data.verifySteps.map((item: Record<string, any>) =>
            translateStep(item, locale)
          )
        : data.verifySteps,

    commonIssues:
      Array.isArray(data.commonIssues)
        ? data.commonIssues.map((item: Record<string, any>) =>
            translateStep(item, locale)
          )
        : data.commonIssues
  } as T;
}
