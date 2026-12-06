# YOLO26 two-stage detector

`YoloPersonTracker` loads the pretrained `yolo26n.pt` COCO model, filters to the person class, and assigns persistent ByteTrack IDs. Ultralytics downloads this person checkpoint on first run unless `YOLO_PERSON_WEIGHTS` points to a local model.

`YoloFaceDetector` loads the trained one-class face checkpoint (`face26n.pt` by default, configurable with `YOLO_FACE_WEIGHTS`) and runs it in a batch over the detected people crops. The app uses the face box to crop the face and passes that crop to InsightFace for recognition. Train the face model with `training/train_yolo_face_detector.ipynb`; set inference image size with `YOLO_FACE_IMGSZ` (default 960). YOLO weights require Ultralytics 8.4.0 or newer for YOLO26.
