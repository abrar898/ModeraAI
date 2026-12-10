import mongoose from 'mongoose';

// Image bytes when S3 is not configured. Kept out of the Submission document so a
// batch of ten 3 MB images doesn't hit MongoDB's 16 MB document limit, and so
// listing submissions never pulls image data.
const imageBlobSchema = new mongoose.Schema(
  {
    data: { type: Buffer, required: true },
    mimetype: { type: String, required: true },
  },
  { timestamps: true }
);

export default mongoose.model('ImageBlob', imageBlobSchema);
