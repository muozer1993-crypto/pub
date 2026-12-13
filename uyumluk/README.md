# uyumluk

Ekşi sözlük kullanıcıları için uyum testi sitesi. Herkes kendi testini hazırlar ve linkini (örneğin bir entry'de) paylaşır. Çözen kişi tek hakla çözer ve sadece toplam uyum yüzdesini görür. Test sahibi de herkesin sonucunu görür. Sonuç kartı ekran görüntüsü alınıp paylaşılabilir; kartın üzerindeki kod `/s/<kod>` adresinde doğrulanır.

> Ekşi sözlük'ün resmi bir parçası değildir. Ekşi'nin üçüncü taraflara açık bir "ekşi ile giriş" sistemi yok. Nick sahipliği, kullanıcının kendi entry'sine ya da biyografisine yazdığı tek kullanımlık bir kodla kanıtlanır. Site ekşi şifresini asla sormaz.

## Çalıştırma

Node.js 22.13 veya üstü gerekir. Bağımlılık yok: `npm install` gerekmez.

```sh
npm start          # http://localhost:3000
npm test           # 69 test: birim + HTTP entegrasyon + sahte ekşi ile doğrulama
```

`NODE_ENV=production` verilmediği sürece site geliştirme modunda açılır (`EKSI_VERIFY=dev`). Bu modda ekşi kontrolü atlanır ve her nick kabul edilir; sayfanın üstünde bunu söyleyen bir uyarı görünür. Bu mod yalnızca yerelde kullanılmalı.

## Özellikler

- **Soru tipleri**
  - tek seçim ve çoklu seçim: her seçeneğin gizli bir işareti vardır (⛔ kırmızı çizgi, 🚩 red flag, 😐 nötr, 💚 yeşil, 💖 ideal, 🌟 altın cevap);
  - sayı/aralık: boy, kilo, uyku saati gibi. İdeal aralığa yakınlıkla puanlanır; kırmızı çizgi ve isteğe bağlı "sert sınır" vardır;
  - sıralama: ideal sıraya uzaklıkla puanlanır;
  - yazılı cevap: meme, trick, zeka, genel kültür ve "nerd tuzağı" soruları. Esnek eşleşme vardır, "lülülülü" gibi tekrarlar ve ufak yazım hataları affedilir. Sayı modu "kırk yedi" gibi yazılı sayıları da anlar.
- **Gizli önem**: her sorunun önemi 0–5 arası (ağırlıkları 0, 1, 2, 4, 7, 12). Çözen kişi ağırlıkları görmez. Kırmızı çizgiler toplamı çarpanla düşürür (yumuşak/normal/acımasız), altın cevaplar küçük bonus verir.
- **Doğru/yanlış gösterilmez**: çözen kişi yalnızca toplam uyumu görür. İstenirse belli bir yüzdenin üstüne çıkanlara özel bir kilitli mesaj açılır.
- **Diğer**: 74 hazır soruluk banka, canlı önizleme, karşılıklı uyum (iki taraf da birbirinin testini çözünce, sadece ikisine görünür), sonuç kartını PNG indirme, keşfet sayfası (isteğe bağlı), admin paneli.

## Hile koruması

- Puanlama yalnızca sunucuda yapılır: seçeneklerin işaretleri, kabul edilen cevaplar, ideal aralıklar ve önemler tarayıcıya hiç gönderilmez. Bunu bir test, çözücünün görebildiği her yanıtı tarayarak kontrol eder.
- Her nick her teste bir kez girebilir: veritabanında `UNIQUE(quiz_id, solver_id)` var. Hesap silinip aynı nickle yeniden açılsa bile ikinci hak yoktur, çünkü nick'in HMAC anahtarı saklanır.
- Sorular tek tek gelir, cevap verilince kilitlenir. Geri dönülemez, ileri atlanamaz, iki kez cevaplanamaz.
- Seçeneklerin sırası her çözümde farklı karışır. Sıralama soruları hiçbir zaman ideal sırayla başlamaz.
- Süreli sorularda saat sunucuda tutulur. Sayfayı yenilemek süreyi sıfırlamaz; süre geçtikten sonra gelen cevap "süre doldu" sayılır.
- Yayınlanan test sürümleri değişmez: test sonradan düzenlenirse eski çözümler eski sürümle kalır.
- Sonuç kartındaki kod `/s/<kod>` adresinde doğrulanır, böylece photoshoplu ekran görüntüsü yakalanır.

## Ekşi doğrulaması

1. Kullanıcı nickini ve bu site için bir şifre seçer, bir kod alır (`uyumluk-xxxxxx`).
2. Kodu kendi bir entry'sine "edit:" olarak ekler (önerilen yol) ya da biyografisine yazar.
3. Sunucu o entry'nin veya profilin herkese açık sayfasını çeker. Entry'nin yazarı o nick olmalı ve kod entry'nin kendi metninde geçmeli. Hesap, nick ekşi'de nasıl yazıyorsa o haliyle açılır.

Ekşi'nin resmi bir API'si yok ve site Cloudflare arkasında. Sunucudan gelen istekler bot duvarına takılabilir. Bu durumda sunucu ekşi'ye istek atmayı bir süre durdurur, kullanıcıya da "admin onayına gönder" seçeneği çıkar (`MANUAL_FALLBACK`). Bekleyen doğrulamalar `/admin` sayfasında onaylanır. **Canlıya almadan önce doğrulamanın gerçek sunucudan çalıştığını mutlaka deneyin.** Engellenirse `EKSI_VERIFY=manual` ile her doğrulama admin onayına düşer.

## Ayarlar (ortam değişkenleri)

| değişken | varsayılan | açıklama |
|---|---|---|
| `PORT`, `HOST` | `3000`, `0.0.0.0` | dinlenen adres |
| `PUBLIC_URL` | `http://localhost:PORT` | sitenin dışarıdan görünen adresi; https ise çerezler `Secure` olur |
| `NODE_ENV` | | `production` verilirse `EKSI_VERIFY=dev` yasaklanır |
| `DATA_DIR`, `DB_FILE` | `./data`, `DATA_DIR/uyumluk.db` | SQLite veritabanı; kalıcı bir diskte olmalı |
| `SECRET` | otomatik (`DATA_DIR/secret.key`) | çerez, CSRF ve nick anahtarları için gizli anahtar; değişirse eski hesaplar eşleşmez |
| `EKSI_VERIFY` | `production`'da `auto`, yoksa `dev` | `auto`, `manual` ya da `dev` |
| `EKSI_METHODS` | `entry,bio` | izin verilen doğrulama yolları |
| `MANUAL_FALLBACK` | açık (`0` kapatır) | ekşi'ye ulaşılamazsa admin onayı seçeneği |
| `EKSI_BASE_URLS` | `https://eksisozluk.com` | virgülle birden fazla adres (alternatif domain) |
| `EKSI_USER_AGENT`, `EKSI_TIMEOUT_MS`, `EKSI_MIN_GAP_MS` | | ekşi istekleri: kimlik, zaman aşımı (10 sn), iki istek arası bekleme (1,5 sn) |
| `ADMIN_NICKS` | | virgülle admin nickleri (bu nickler de doğrulamadan geçer) |
| `TRUST_PROXY` | kapalı | ters proxy arkasındaysa `1` (gerçek IP için `X-Forwarded-For`) |
| `MAX_QUIZZES_PER_USER` | `12` | kişi başı test sınırı |
| `APP_NAME` | `uyumluk` | site adı |

Örnek canlı çalıştırma:

```sh
NODE_ENV=production PUBLIC_URL=https://uyumluk.example TRUST_PROXY=1 \
DATA_DIR=/var/lib/uyumluk ADMIN_NICKS=benim-nickim npm start
```

## Yapı

- `shared/`: hem sunucuda hem tarayıcıda çalışan kod: puanlama, yazı eşleştirme, test şeması, soru bankası.
- `server/`: `node:http` ve `node:sqlite`; oturum, CSRF, hız sınırı ve ekşi doğrulaması.
- `public/`: istemci (ES modülleri, sıkı CSP: satır içi script ve stil yok).
- `test/`: `node:test` testleri.

## Bilinen eksikler, sonraki adımlar

- **Puanlama ince ayarı**:
  - altın cevap bonusu şu an kırmızı çizgi çarpanından sonra ekleniyor; önce eklenmeli;
  - çoklu seçimde az seçen avantajlı;
  - süreli bir tercih sorusunda süreyi bilerek doldurmak kırmızı çizgiden kaçırıyor.
- **Gizlilik**:
  - kırmızı çizgi sayısı ipucu açıksa herkese açık kartta görünüyor;
  - karşılıklı uyum PNG'ye basılıyor;
  - hassas sorular (din, siyaset, sağlık) için ayrı rıza ya da pas seçeneği yok.
- **Moderasyon**: şikayet butonu, test sahibinin bir nick'i engellemesi ve "bir hak daha ver" henüz yok.
- **Soru bankası**: müzik, dizi/film ve genel kültür kategorileri henüz boş. Bankadaki sorular otomatik kontrolden geçti ama elle tek tek gözden geçirilmedi.
- **Hukuk**: KVKK aydınlatma metni ve saklama süreleri yazılmadı.
