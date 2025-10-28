module.exports = {
    packagerConfig: { icon: 'renderer/assets/icons/app-icon-512' },
    makers: [
        new (require('@electron-forge/maker-msix'))({
            identityName: 'com.felixschmitt.nflroom',
            packageDisplayName: 'NFL Live Room',
            publisher: 'CN=Felix Schmitt',
            publisherDisplayName: 'Felix Schmitt',
            languages: ['en-US','de-DE'],
            capabilities: ['internetClient']
        })
    ]
};
