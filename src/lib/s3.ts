import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { randomUUID } from 'crypto';

const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'ap-south-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
});

/**
 * Uploads a base64 encoded file or data URI to S3.
 * If the upload fails, it ignores the error and returns a placeholder URL.
 * 
 * @param base64Data The base64 string or data URI (e.g. data:image/jpeg;base64,...)
 * @param folder The folder name in the S3 bucket
 * @returns The public URL of the uploaded file
 */
export const uploadBase64ToS3 = async (base64Data: string, folder = 'documents'): Promise<string> => {
  try {
    if (!base64Data) return '';

    const ALLOWED_MIME_TYPES = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'application/pdf',
    ]);
    const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

    // Check if it's a data URI and extract mime type and base64 string
    const matches = base64Data.match(/^data:([A-Za-z0-9-+\/]+);base64,(.+)$/);
    
    let buffer: Buffer;
    let contentType = 'image/jpeg';
    let extension = 'jpg';

    if (matches && matches.length === 3) {
      contentType = matches[1].toLowerCase();
      if (!ALLOWED_MIME_TYPES.has(contentType)) {
        throw new Error(`Unsupported file type: ${contentType}`);
      }
      buffer = Buffer.from(matches[2], 'base64');
      extension = contentType.split('/')[1] || '';
      if (extension === 'jpeg') extension = 'jpg';
    } else {
      // Assume raw base64 image if no data URI prefix
      buffer = Buffer.from(base64Data, 'base64');
    }

    if (buffer.length > MAX_BYTES) {
      throw new Error('File exceeds maximum allowed size (5MB)');
    }

    const fileName = `${folder}/${randomUUID()}${extension ? `.${extension}` : ''}`;
    const bucketName = process.env.AWS_S3_BUCKET_NAME || 'laundry-bucket';

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: fileName,
      Body: buffer,
      ContentType: contentType,
      // ACL: 'public-read', // Ensure bucket policies allow this if needed
    });

    await s3Client.send(command);

    return `https://${bucketName}.s3.${process.env.AWS_REGION || 'ap-south-1'}.amazonaws.com/${fileName}`;
  } catch (error) {
    console.error('S3 Upload Error, falling back to placeholder URL:', error);
    // Ignore error and return a placeholder URL as requested
    return 'https://via.placeholder.com/150';
  }
};
