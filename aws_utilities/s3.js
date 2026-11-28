// Amazon S3 + CloudFront: where the note PDFs live.
// The bucket is private. Nobody can download straight from S3; files are only
// served through CloudFront, which caches them close to the user.
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const client = new S3Client({ region: "us-west-2" });

const BUCKET_NAME = "a01453896-study-stack";
const CLOUD_FRONT_LINK = "dkophzywf8z9q.cloudfront.net";

// Upload a file to the bucket under `key` (its path inside the bucket).
// file_name is the original name, so a downloaded copy keeps it instead of the key.
function addObjectToS3(key, body, content_type, file_name){
    const params = {
        Bucket: BUCKET_NAME,
        Key: key,
        Body: body,
        ContentType: content_type,
        // "inline" lets the browser show the PDF; "filename" is used when the user saves it.
        ContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(file_name)}`
    }

    const command = new PutObjectCommand(params);
    const response = client.send(command);
    return response;
}

function deleteObjectFromS3(key){
    const params = {
        Bucket: BUCKET_NAME,
        Key: key
    }

    const command = new DeleteObjectCommand(params);
    const response = client.send(command);
    return response;
}

// The public link for a file: https://<cloudfront domain>/<object key>
function getCloudFrontUrl(key){
    return `https://${CLOUD_FRONT_LINK}/${key}`;
}

module.exports = {addObjectToS3, deleteObjectFromS3, getCloudFrontUrl};
