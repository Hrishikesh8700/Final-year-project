# Model training options

For YOLO26 face detector training, choose either Google Colab or Ultralytics Platform. Both use the same labeled face dataset and produce weights for this project. Colab uses its selected runtime GPU and does not spend Ultralytics cloud credits. Ultralytics Platform uses the account's credit balance for its cloud GPU.

## Option A: Google Colab

Open `train_yolo_face_detector.ipynb` in Colab and select a GPU runtime (for example, a T4). Upload the Ultralytics `.ndjson` export when prompted. The notebook explicitly awaits Ultralytics' NDJSON converter before calling `model.train()`, which avoids Colab's `asyncio.run()` event-loop error. It trains YOLO26n for 60 epochs at image size 960, evaluates the best checkpoint, and downloads `face26n.pt`.

If the NDJSON image links have expired or cannot be reached, create a fresh export and upload it again. You can also convert an already downloaded dataset to regular YOLO folder format before training.

## Option B: Ultralytics cloud

1. Upload the `.ndjson` dataset to [Ultralytics Platform](https://platform.ultralytics.com/) as a dataset.
2. Open the dataset's training flow and choose YOLO26n for detection.
3. Set the same training values as the Colab notebook (60 epochs, image size 960), then choose a GPU.
4. Check the platform's live cost estimate against your available credit before starting. Training is billed by GPU time; the estimate depends on the dataset, settings, and GPU.
5. When training finishes, download the best checkpoint (`best.pt`) and rename it to `face26n.pt` for the app.

Ultralytics documents current credit rules and cloud GPU pricing in its [billing guide](https://docs.ultralytics.com/platform/account/billing) and [cloud training guide](https://docs.ultralytics.com/platform/train/cloud-training). Prices and estimates can change, so use the amount shown in the training dialog.

## Other notebooks

- `finetune_whisper_for_app.ipynb` fine-tunes pretrained Whisper from labeled audio/transcript pairs and exports a Faster-Whisper model. It is separate from YOLO cloud training.

- `train_yolo_face_detector.ipynb` fine-tunes a YOLO26 face detector and exports `face26n.pt`.
- `finetune_whisper_for_app.ipynb` fine-tunes pretrained Whisper from labeled audio/transcript pairs and exports a Faster-Whisper model.

## Face dataset

Use Ultralytics YOLO detection format with one class named `face` (class ID `0`). Annotate faces, not full person boxes. Include full-frame webcam images at the resolution you will use in production, with many examples of the smallest faces at the farthest seats, different lighting, head angles, and partial occlusion. Keep people in the validation split who do not appear in training when possible.

```text
face_yolo/
  images/train/...
  images/val/...
  labels/train/...
  labels/val/...
```

Each image has a same-named `.txt` label file. Each face label is `0 x_center y_center width height`, with all box values normalized from 0 to 1. In Colab, fine-tune from `yolo26n.pt`, evaluate on the held-out validation images, and download `face26n.pt` to the project root. Set `YOLO_FACE_WEIGHTS` if you store it elsewhere. The app reads the trained face model on its next launch.

The app uses the pretrained `yolo26n.pt` COCO model for stage one (person detection plus ByteTrack IDs); this person model does not need your face annotations or custom training. Stage two runs your fine-tuned `face26n.pt` on each detected person crop and sends the detected face crop to InsightFace for the 512-D embedding and database match. YOLO26's input size is configurable with `YOLO_FACE_IMGSZ` (default 960) to help detect small faces; actual detail still depends on webcam resolution, focus, lighting, and the number of face pixels captured.

## Whisper dataset

Provide `train.csv`, `valid.csv`, and the referenced audio clips in a Google Drive folder. Both CSV files use `audio,text` columns. Audio paths are relative to that folder unless absolute. Use accurate, manually checked transcripts and clips of 30 seconds or less. The notebook exports a CTranslate2 directory for experimentation. The app currently always loads the pretrained Faster-Whisper `small` model and ignores fine-tuned exports.

The project has no labeled training dataset or custom trained Whisper weights. Fine-tuning cannot run until those files are supplied in Colab. Keep validation clips separate from the training clips so the reported word error rate measures unseen speech.
