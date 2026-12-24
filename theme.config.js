/** @type {const} */
const themeColors = {
  primary: { light: '#146C94', dark: '#58B3D8' },
  primaryFill: { light: '#146C94', dark: '#236F8F' },
  primaryStrong: { light: '#0E4964', dark: '#C5EFFF' },
  primarySurface: { light: '#E5F4FB', dark: '#133B4C' },
  primaryBorder: { light: '#C9E7F4', dark: '#25627B' },
  background: { light: '#F7F8FA', dark: '#111A20' },
  surface: { light: '#FFFFFF', dark: '#1B2830' },
  surfaceSecondary: { light: '#F2F5F7', dark: '#23343E' },
  foreground: { light: '#17212B', dark: '#E6F1F5' },
  muted: { light: '#637381', dark: '#9BB0BA' },
  placeholder: { light: '#8493A0', dark: '#7F98A4' },
  border: { light: '#DCE5EA', dark: '#31434E' },
  success: { light: '#1D7A46', dark: '#66C48B' },
  successSurface: { light: '#E8F6ED', dark: '#173D2A' },
  successBorder: { light: '#C9E8D4', dark: '#306849' },
  warning: { light: '#B86908', dark: '#F0AE46' },
  warningSurface: { light: '#FFF9E9', dark: '#41351B' },
  warningBorder: { light: '#F0DB9C', dark: '#705C29' },
  error: { light: '#C53A31', dark: '#F17B71' },
  errorSurface: { light: '#FDECEB', dark: '#442624' },
  errorBorder: { light: '#F5CBC7', dark: '#7C423D' },
  // 式のキャレット専用。青=単位・黄=定数・赤=未対応単位のどれとも重ならない色にする。
  caret: { light: '#D0208F', dark: '#FF7AC8' },
  caretSurface: { light: '#FDEBF6', dark: '#45243A' },
  caretBorder: { light: '#F3C4E0', dark: '#7D3F67' },
  onPrimary: { light: '#FFFFFF', dark: '#FFFFFF' },
  overlay: { light: 'rgba(23, 33, 43, 0.32)', dark: 'rgba(0, 0, 0, 0.58)' },
};

module.exports = { themeColors };
