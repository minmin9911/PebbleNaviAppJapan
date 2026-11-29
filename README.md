# NaviAppJapan

本アプリケーションは [Navi App](https://github.com/JonnyKreng/pebble-navi) の日本語化フォークです。日本語版独自の機能をいくつか加えています。

スマートフォンの Pebble アプリの設定画面から行き先を検索し、時計で道順を確認できます。よく行く場所を保存して、時計から選ぶこともできます。

## 主な機能

- スマートフォンの設定画面から目的地を検索し、お気に入りに登録せずに案内を開始
- お気に入りの地点の保存と、時計からの目的地・履歴の選択
- 時計で地図と経路、次の曲がり角までの距離や方向を表示
- 徒歩・自転車・車の経路検索
- 地図を北固定・案内方向・進行方向に合わせて表示
- 徒歩の移動軌跡を地図に表示（初期設定は OFF）
- 地図を見やすくするメリハリ表示や、案内文字サイズの設定
- 時計からの音声入力による目的地検索

## 使い方

1. Pebble アプリで NaviAppJapan の設定画面を開きます。
2. 目的地を検索し、候補を選んで案内を開始します。よく使う場所は保存することもできます。
3. 時計で地図と案内を確認します。保存した地点や目的地履歴は時計から選べます。

## 利用にあたって

- 日本語の表示には、時計に日本語を表示できるフォントが必要です。
- 地図・経路・地点の情報は各提供元のデータに基づきます。実際の道路状況や目的地の入口を確認し、安全に注意してご利用ください。
- 目的地の検索や経路・地図の取得には、スマートフォンの通信と位置情報が必要です。利用する機能に応じ、現在地・目的地の座標、地図の表示範囲や検索語が外部サービスに送信されます。
- 案内を開始した目的地は、お気に入りに登録しない場合も、スマートフォン側の履歴に最大20件保存されます。
- 音声認識の精度は Pebble 側の認識機能や設定、利用環境に依存します。
- 案内中は位置情報や通信を使用します。使い終わったらアプリを終了してください。

## Acknowledgements

NaviAppJapan is a Japanese fork of [Navi App by JonnyKreng](https://github.com/JonnyKreng/pebble-navi). Thank you, JonnyKreng, for creating and sharing this wonderful navigation app.

## 地図・検索サービス

地図は OpenStreetMap、経路は FOSSGIS の OSRM、地点検索は OpenPOI、Photon、国土地理院の住所検索を利用しています。出典や関連情報は [ATTRIBUTIONS.md](ATTRIBUTIONS.md) をご覧ください。

## 開発

時計側は C、スマートフォン側は TypeScript で実装しています。開発には [CloudPebble](https://cloudpebble.repebble.com/) を使用しています。

GitHub のリポジトリから CloudPebble にソースを取り込み、ビルドします。実機へのインストールには、スマートフォンの Pebble アプリで Development Connect を使用します。

## ライセンス

[GNU General Public License v3.0](LICENSE)。地図データや外部サービスには、それぞれの利用条件が適用されます。
