# uyumluk

Ekşi sözlük kullanıcıları için uyum testi sitesi. Herkes kendi testini hazırlar ve linkini (örneğin bir entry'de) paylaşır. Çözen kişi tek hakla çözer ve sadece toplam uyum yüzdesini görür. Test sahibi de herkesin sonucunu görür. Sonuç kartı ekran görüntüsü alınıp paylaşılabilir; kartın üzerindeki kod `/s/<kod>` adresinde doğrulanır.

> Ekşi sözlük'ün resmi bir parçası değildir. Ekşi'nin üçüncü taraflara açık bir "ekşi ile giriş" sistemi yok. Nick sahipliği, kullanıcının kendi entry'sine ya da biyografisine yazdığı tek kullanımlık bir kodla kanıtlanır. Site ekşi şifresini asla sormaz.

## Çalıştırma

Node.js 22.13 veya üstü gerekir. Bağımlılık yok: `npm install` gerekmez.

```sh
npm start          # http://localhost:3000
npm test           # birim, HTTP entegrasyon, sahte ekşi ile doğrulama, yönetim komutu
npm run eksi-check -- 1 ssg   # bu makineden gerçek ekşi okunabiliyor mu (bkz. "Ekşi doğrulaması")
```

`NODE_ENV=production` verilmediği sürece site geliştirme modunda açılır (`EKSI_VERIFY=dev`). Bu modda ekşi kontrolü atlanır ve her nick kabul edilir; sayfanın üstünde bunu söyleyen bir uyarı görünür. Bu mod yalnızca yerelde kullanılmalı.

## Özellikler

- **Soru tipleri**
  - tek seçim ve çoklu seçim: her seçeneğin gizli bir işareti vardır (⛔ kırmızı çizgi, 🚩 red flag, 😐 nötr, 💚 yeşil, 💖 ideal, 🌟 altın cevap);
  - sayı/aralık: boy, kilo, uyku saati gibi. İdeal aralığa yakınlıkla puanlanır; kırmızı çizgi ve isteğe bağlı "sert sınır" vardır. Saat ölçeği gece yarısını geçebilir;
  - sıralama: ideal sıraya uzaklıkla puanlanır;
  - yazılı cevap: meme, trick, zeka, genel kültür ve "nerd tuzağı" soruları. Esnek eşleşme vardır, "lülülülü" gibi tekrarlar ve ufak yazım hataları affedilir. Sayı modu "kırk yedi" gibi yazılı sayıları da anlar.
- **Gizli önem**: her sorunun önemi 0–5 arası (ağırlıkları 0, 1, 2, 4, 7, 12). Çözen kişi ağırlıkları ve işaretleri görmez.
- **Doğru/yanlış gösterilmez**: çözen kişi yalnızca toplam uyumu görür. İstenirse belli bir yüzdenin üstüne çıkanlara özel bir kilitli mesaj açılır. En az bir kırmızı çizgiye basıldıysa bunu sadece çözen görür, kaç tane ve hangisi olduğu söylenmez.
- **Sonuç kartı**: PNG indirme; entry, spoiler ve mesaj için hazır paylaşım metinleri (ekşi `@nick`'i link yapmadığı için düz nick yazılır). Sıralama çözüm anında dondurulur; test sahibi açtıysa, en az 5 kişi çözmüşse ve çözen üst yarıdaysa gösterilir. Karşılıklı uyum karta basılmaz, sadece iki tarafa görünür. Çözen kendi verdiği cevapları görebilir, kartın linkini kaldırıp yenisini alabilir (`/sonucum/<id>` her zaman kendisine açıktır).
- **Test sağlığı**: oluşturucu, alınabilecek en iyi ve en kötü yüzdeyi ve uyarıları canlı gösterir (az soru, çok kırmızı çizgi, hiçbir şey ölçmeyen soru, süreli tercih sorusu, boy/kiloda sert sınır, hassas konu...). Hesap kurtarma sorusuna benzeyen sorular ("ilk evcil hayvanının adı" vb.) ve telefon, e-posta gibi iletişim bilgileri yayınlamayı engeller.
- **Moderasyon**: şikayet butonu (test, sonuç kartı, kullanıcı); 3 farklı kişi şikayet edince test keşfet'ten kalkar; admin şikayet kuyruğu. Test sahibi bir nick'i engelleyebilir ve bir çözene en fazla iki kez "bir hak daha" verebilir: eski sonuç arşive kalkar, yeni kartta "N. deneme" yazar.
- **Diğer**: 158 hazır soruluk banka (fizik, yaşam, yemek, ilişki, ekşi, müzik, dizi/film/oyun, meme, zeka, genel kültür), canlı önizleme, keşfet sayfası (isteğe bağlı), admin paneli ve komut satırı yönetim aracı, Docker dosyaları.

## Puanlama

Hesap `shared/scoring.js` dosyasının başında yazılıdır. Kısaca:

- Her soru 0 ile 1 arası puan alır, sonra o sorudaki en iyi sonuca göre ölçeklenir: test sahibi bir soruda en fazla 💚 vermişse 💚 tam puan sayılır, yani her testte %100 mümkündür.
- Toplam, önem ağırlıklarıyla ağırlıklı ortalamadır. Herkesin aynı sonucu alacağı, hiçbir şey ölçmeyen sorular hesaba girmez.
- 🌟 altın cevaplar küçük bir bonus ekler (tanesi +7, en fazla +20). Kırmızı çizgi çarpanı (yumuşak ×0,75, normal ×0,5, acımasız ×0,2) bonustan **sonra** uygulanır, yani altın cevap kırmızı çizgiyi silmez.
- Çoklu seçimde seçilenlerin değerleri toplanır (💖 🌟 +2, 💚 +1, 😐 0, 🚩 -1, ⛔ -3) ve o soruda mümkün olan en iyi ve en kötü seçimlere göre ölçeklenir. Tek bir güvenli şık seçip köşeye çekilmek avantaj sağlamaz.
- Süresi dolan soru o sorudaki en kötü cevap sayılır; süreyi bilerek doldurup kırmızı çizgiden kaçılamaz.

## Hile koruması

- Puanlama yalnızca sunucuda yapılır: seçeneklerin işaretleri, kabul edilen cevaplar, ideal aralıklar ve önemler tarayıcıya hiç gönderilmez. Bunu bir test, çözücünün görebildiği her yanıtı tarayarak kontrol eder.
- Her nick her teste bir kez girebilir: veritabanında `UNIQUE(quiz_id, solver_id)` var. Hesap silinip aynı nickle yeniden açılsa bile ikinci hak yoktur, çünkü nick'in HMAC anahtarı saklanır. Tekrar hakkını sadece test sahibi verebilir ve kartta görünür.
- Sorular tek tek gelir, cevap verilince kilitlenir. Geri dönülemez, ileri atlanamaz, iki kez cevaplanamaz.
- Seçeneklerin sırası her çözümde farklı karışır. Sıralama soruları hiçbir zaman ideal sırayla başlamaz.
- Süreli sorunun içeriği, çözen "hazırım"a basmadan gönderilmez; saat o anda sunucuda başlar. Sayfayı yenilemek süreyi sıfırlamaz; süre geçtikten sonra gelen cevap "süre doldu" sayılır.
- Yayınlanan test sürümleri değişmez: test sonradan düzenlenirse eski çözümler eski sürümle kalır.
- Sonuç kartındaki kod `/s/<kod>` adresinde doğrulanır, böylece photoshoplu ekran görüntüsü yakalanır. Kaldırılan kartın eski linki açılmaz.

## Ekşi doğrulaması

1. Kullanıcı nickini ve bu site için bir şifre seçer, bir kod alır (`uyumluk-xxxxxx`).
2. Kodu kendi bir entry'sine "edit:" olarak ekler (önerilen yol) ya da biyografisine yazar.
3. Sunucu o entry'nin veya profilin herkese açık sayfasını çeker. Entry'nin yazarı o nick olmalı ve kod entry'nin kendi metninde geçmeli. Hesap, nick ekşi'de nasıl yazıyorsa o haliyle açılır.

Ekşi'nin resmi bir API'si yok ve site Cloudflare arkasında. Sunucudan gelen istekler bot duvarına takılabilir. Bu durumda sunucu ekşi'ye istek atmayı bir süre durdurur, kullanıcıya da "admin onayına gönder" seçeneği çıkar (`MANUAL_FALLBACK`). Bekleyen doğrulamalar `/admin` sayfasında onaylanır. **Canlıya almadan önce doğrulamanın gerçek sunucudan çalıştığını mutlaka deneyin.** Engellenirse `EKSI_VERIFY=manual` ile her doğrulama admin onayına düşer.

Denemek için tek komut var. Sitenin duracağı makinede çalıştırın, çünkü engel isteğin geldiği adrese göre değişir:

```sh
npm run eksi-check -- <entry no ya da linki> [nick] [--kod uyumluk-xxxxxx]
npm run eksi-check -- 1 ssg                                   # herkese açık bir entry ve bir profil
docker compose exec uyumluk node scripts/eksi-check.js 1 ssg  # konteynerin içinden
```

Komut, sunucunun kullandığı istemciyle (aynı `EKSI_USER_AGENT`, `EKSI_BASE_URLS`, `EKSI_TIMEOUT_MS`) entry sayfasını ve nick verildiyse profil sayfasını birer kez okur. Giriş yapmaz, veritabanına dokunmaz. Her sayfa için tek satır yazar: `[tamam]` (yazar ve metin okundu), `[engel]` (ekşi bu makineyi bot duvarına aldı), `[yapı]` (sayfa geldi ama beklenen işaretler yok, `server/eksi.js` güncellenmeli), `[ağ]` (istek cevap almadı), `[yok]` (öyle bir sayfa yok). `--kod` verilirse kodun entry metninde ya da biyografide geçip geçmediğine de bakar. Hepsi `[tamam]` ise çıkış kodu `0`, değilse `1` olur.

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
| `TRUST_PROXY` | kapalı | önündeki güvenilen ters proxy sayısı: `1` (ya da `true`) tek proxy, `N` arka arkaya N proxy. gerçek IP `X-Forwarded-For`'un sağından N. kayıttan alınır; soldakileri istemci kendi yazabildiği için hiç kullanılmaz. kapalıyken bağlantının adresi geçerlidir |
| `MAX_QUIZZES_PER_USER` | `12` | kişi başı test sınırı |
| `APP_NAME` | `uyumluk` | site adı |

Örnek canlı çalıştırma:

```sh
NODE_ENV=production PUBLIC_URL=https://uyumluk.example TRUST_PROXY=1 \
DATA_DIR=/var/lib/uyumluk ADMIN_NICKS=benim-nickim npm start
```

Proxy, istemcinin adresini `X-Forwarded-For`'un sonuna eklemeli (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, Caddy ve çoğu PaaS bunu kendiliğinden yapar) ve uygulamanın portu dışarıdan doğrudan erişilemez olmalı; yoksa herkes IP'sini kendisi yazar ve hız sınırları işe yaramaz.

## Yönetim komutları

Sunucu çalışırken de kullanılabilir (aynı veritabanı, aynı ortam değişkenleri: `DATA_DIR`, `DB_FILE`, `SECRET`). Sunucunun açık olması gerekmez.

```sh
npm run admin -- stats                     # genel sayılar
npm run admin -- queue                     # admin onayı bekleyen doğrulamalar
npm run admin -- approve <doğrulama-id>
npm run admin -- reject <doğrulama-id> [not]
npm run admin -- verify <nick>             # hesabı elle açar/doğrular, tek seferlik şifre yazar
npm run admin -- reset-password <nick>     # yeni şifre yazar, açık oturumları kapatır
npm run admin -- ban <nick>                # oturumlar kapanır, açık testleri kapatılır
npm run admin -- unban <nick>
npm run admin -- remove-quiz <slug>
npm run admin -- delete-user <nick>        # kullanıcının kendi hesap silmesiyle aynı etki
```

Boşluklu nickler tırnakla ya da düz yazılabilir (`ban "hede hödö"` ya da `ban hede hödö`). Çıkış kodu: `0` tamam, `1` işlem yapılamadı (bulunamadı, engelli...), `2` yanlış kullanım. Yazılan şifreler bir daha gösterilmez; kullanıcıya güvenli bir yoldan iletilmeli. Her işlem `audit` tablosuna `cli:` notuyla yazılır.

## Docker

```sh
docker build -t uyumluk .
docker run -d -p 3000:3000 -v uyumluk-data:/data \
  -e PUBLIC_URL=https://uyumluk.example -e ADMIN_NICKS=benim-nickim -e TRUST_PROXY=1 uyumluk
```

İmaj resmi `node:22-alpine` üzerine kurulur (22.13 altıysa build durur), root olmayan `node` kullanıcısıyla çalışır, `NODE_ENV=production` ve `DATA_DIR=/data` (volume) ayarlıdır, `/healthz` ile sağlık kontrolü yapar. Veritabanı ve `secret.key` volume'da durur: volume silinirse hesaplar eşleşmez. Örnek bir `docker-compose.yml` var (adlandırılmış volume, `PUBLIC_URL`, `ADMIN_NICKS`, `TRUST_PROXY`); önüne https veren bir ters proxy koyun. Yönetim komutları konteyner içinde çalışır:

```sh
docker compose exec uyumluk node scripts/admin.js stats
```

## Uçtan uca test

```sh
npm run e2e
```

Playwright ve Chromium gerekir (uygulamanın bağımlılığı değildir, ayrıca kurulu olmalı). Rastgele bir boş portta, geçici bir `DATA_DIR` ve `EKSI_VERIFY=dev` ile yeni bir sunucu açar; arayüzden iki kullanıcı kaydeder, hazır paketle ve hazır sorulardan bir test kurar, önizler, yayınlar, diğer kullanıcıyla çözer (her soru tipini genel olarak cevaplar; süreli sorudan önce "hazır" butonu varsa basar), sonuç sayfasını, tek hak kuralını, panel ve sonuçlar sayfalarını kontrol eder. Herhangi bir konsol hatası, sayfa hatası ya da 500 ve üstü HTTP yanıtı testi düşürür. Ekran görüntüleri (iPhone boyutu ve bir masaüstü sayfası, `deviceScaleFactor` 2) `e2e/shots/` klasörüne kaydedilir; bu klasör git'e girmez.

## Yapı

- `shared/`: hem sunucuda hem tarayıcıda çalışan kod: puanlama, yazı eşleştirme, test şeması, soru bankası.
- `server/`: `node:http` ve `node:sqlite`; oturum, CSRF, hız sınırı ve ekşi doğrulaması.
- `public/`: istemci (ES modülleri, sıkı CSP: satır içi script ve stil yok).
- `test/`: `node:test` testleri.

## Bilinen eksikler, sonraki adımlar

- **Ekşi doğrulaması gerçek sunucudan hâlâ denenmedi.** Geliştirme ortamlarının ağı ekşi'ye çıkışa izin vermiyor (26.12.2026'da tekrar denendi, istek ekşi'ye ulaşmadan reddedildi). Koddaki sayfa işaretleri (`li[data-id][data-author]`, `div.content`, `a.entry-author`, `h1#user-profile-title`) açık kaynak ekşi okuyucularının kullandıklarıyla aynı, ama canlı sayfayla karşılaştırılmadı. Sitenin duracağı makinede `npm run eksi-check -- 1 ssg` bunu birkaç saniyede gösterir. Ekşi'nin sayfa yapısı ya da bot koruması değişirse otomatik kontrol çalışmaz; o zaman `EKSI_VERIFY=manual` ile admin onayına geçilir.
- **Gizlilik**: hassas sorular (din, siyaset, sağlık) için test sağlığı uyarı veriyor, ama çözen için ayrı bir rıza ya da pas seçeneği yok.
- **Soru bankası**: şablonlar otomatik kontrolden ve ikinci bir doğrulama turundan geçti, yine de bilgi sorularının cevaplarını yayından önce bir insanın okuması iyi olur.
- **Docker**: imaj 26.12.2026'da derlendi ve çalıştırıldı (240 MB, `node` kullanıcısı, `/healthz` 200, sağlık durumu `healthy`, yönetim komutu konteyner içinde çalışıyor, konteyner silinip yeniden açılınca volume'daki veritabanı ve `secret.key` yerinde kalıyor). `docker compose` ve https veren ters proxy ile birlikte denenmedi.
- **Hukuk**: KVKK aydınlatma metni ve saklama süreleri yazılmadı.
