import QRCode from 'qrcode';

export async function generateQrDataUrl(text: string, width = 180): Promise<string> {
  return QRCode.toDataURL(text, {
    width,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111112',
      light: '#FFFFFF',
    },
  });
}

export async function generateQrSvg(text: string, width = 160): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    width,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111112',
      light: '#FFFFFF',
    },
  });
}
