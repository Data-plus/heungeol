# 사용한 오픈소스

| 이름 | 쓰임 | 라이선스 |
|---|---|---|
| [Electron](https://github.com/electron/electron) | 프로그램 틀 | MIT |
| [shazamio-core](https://github.com/Inrixia/shazamio-core) | 소리 지문 만들기. [SongRec](https://github.com/marin-m/SongRec)에서 온 코드 포함 | MIT, GPL-3.0-or-later |
| [kuromoji.js](https://github.com/sglkc/kuromoji.js) | 일본어 형태소 분석 | Apache-2.0 |
| IPADIC (kuromoji.js에 포함) | 일본어 사전 | IPADIC license |
| [Transformers.js](https://github.com/huggingface/transformers.js) | 음성 인식 실행 | Apache-2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | 음성 인식 실행 | MIT |
| [sharp](https://github.com/lovell/sharp), libvips | Transformers.js가 쓰는 라이브러리 | Apache-2.0, LGPL-3.0-or-later |
| [ws](https://github.com/websockets/ws) | 브라우저 확장과 통신 | MIT |
| [Pretendard](https://github.com/orioncactus/pretendard), Nanum Pen Script, Gowun Batang, Dongle | 글꼴 | OFL-1.1 |

음성 인식 모델은 설치 파일에 들어 있지 않고, 정밀 싱크를 켤 때 [onnx-community/whisper-small_timestamped](https://huggingface.co/onnx-community/whisper-small_timestamped)에서 내려받습니다.

글꼴 라이선스 전문은 `app/fonts`에, 나머지는 각 패키지 폴더에 들어 있습니다.
