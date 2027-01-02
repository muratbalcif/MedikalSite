/** Texts a product needs before the web store shows it. */
export const webTexts = {
  webEnabled: true,
  description: 'Test açıklaması',
  metaTitle: 'Test başlığı',
  metaDescription: 'Test SEO açıklaması',
};

export const webReady = {
  ...webTexts,
  images: {
    create: { url: 'https://cdn.example.com/test.jpg', isPrimary: true },
  },
};
