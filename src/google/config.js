// Проєкт Google Cloud «Komora». Ці значення не секретні: їх видно в коді будь-якого сайту,
// а захищені вони прив'язкою до адреси sdhnik.github.io у налаштуваннях проєкту.
export const GOOGLE = {
  clientId: '195526033761-accuoalirmm964kmilms1b69a6qdtvf1.apps.googleusercontent.com',
  apiKey: 'AIzaSyBOa-XuCSDCoD0H0vDgf013O-kq0ZebHS4', // лише Google Picker API (спільна комора)
  appId: '195526033761',
};

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const SCOPES = [DRIVE_SCOPE, 'openid', 'email', 'profile'].join(' ');
