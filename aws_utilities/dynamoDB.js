const { DynamoDBClient, PutItemCommand, GetItemCommand, UpdateItemCommand, AttributeValueUpdate$, QueryCommand, DeleteItemCommand } = require("@aws-sdk/client-dynamodb");
const client = new DynamoDBClient({region: "us-west-2"});

const NOTES_TABLE = "notes";
// Global secondary index on the notes table: partition key owner_email, sort key uploaded_at.
// It lets us fetch one user's notes (newest first) without scanning the whole table.
const NOTES_BY_OWNER_INDEX = "owner_email-uploaded_at-index";

// A DynamoDB item can be at most 400 KB, counting every attribute. Long PDFs can
// have more text than that, so keep the first 300 KB and leave room for the rest.
const MAX_TEXT_BYTES = 300000;

function createRowInDynamoDb(email){
    const params = {
        TableName: "project",
        Item:{
            email: { S: email }
        }
    };

    const command = new PutItemCommand(params);
    const response = client.send(command);

    return response;
}

function getUser(email){
    const params = {
        TableName: "project",
        Key: {
            email: {
                S: email
            }
        }
    }

    const command = new GetItemCommand(params);
    const response = client.send(command);
    return response
}

// Cut text to at most maxBytes of UTF-8 without splitting a character in half.
function truncateBytes(text, maxBytes){
    const buf = Buffer.from(text, "utf8");
    if (buf.length <= maxBytes) return text;
    return new TextDecoder().decode(buf.subarray(0, maxBytes)).replace(/�+$/, "");
}

// Turn a DynamoDB item into the note shape the front end already uses.
function itemToNote(item){
    return {
        id:         item.id.S,
        title:      item.title.S,
        course:     item.course.S,
        fileName:   item.file_name.S,
        mimeType:   item.mime_type.S,
        uploadedAt: item.uploaded_at.S,
        fileKey:    item.file_key.S,
        text:       item.text ? item.text.S : "",
        ownerEmail: item.owner_email.S
    };
}

async function createNote(id, title, course, file_name, mime_type, uploaded_at, file_key, text, owner_email){
    const params = {
        TableName: NOTES_TABLE,
        Item: {
            id:          { S: id },
            title:       { S: title },
            course:      { S: course },
            file_name:   { S: file_name },
            mime_type:   { S: mime_type },
            uploaded_at: { S: uploaded_at },
            file_key:    { S: file_key },
            text:        { S: truncateBytes(text, MAX_TEXT_BYTES) },
            owner_email: { S: owner_email }
        },
        // Never overwrite an existing note that happens to share the id.
        ConditionExpression: "attribute_not_exists(id)"
    };

    await client.send(new PutItemCommand(params));
    return itemToNote(params.Item);
}

// One note, but only if it belongs to owner_email. Returns null otherwise.
async function getNote(id, owner_email){
    const response = await client.send(new GetItemCommand({
        TableName: NOTES_TABLE,
        Key: { id: { S: id } }
    }));
    if (!response.Item || response.Item.owner_email.S !== owner_email) return null;
    return itemToNote(response.Item);
}

// All of one user's notes, newest first.
async function listNotes(owner_email){
    const notes = [];
    let startKey;
    // A Query returns at most 1 MB per call, so keep going until there are no more pages.
    do {
        const response = await client.send(new QueryCommand({
            TableName: NOTES_TABLE,
            IndexName: NOTES_BY_OWNER_INDEX,
            KeyConditionExpression: "owner_email = :owner",
            ExpressionAttributeValues: { ":owner": { S: owner_email } },
            ScanIndexForward: false,
            ExclusiveStartKey: startKey
        }));
        notes.push(...response.Items.map(itemToNote));
        startKey = response.LastEvaluatedKey;
    } while (startKey);
    return notes;
}

// Delete a note, but only if it belongs to owner_email.
async function deleteNote(id, owner_email){
    await client.send(new DeleteItemCommand({
        TableName: NOTES_TABLE,
        Key: { id: { S: id } },
        ConditionExpression: "owner_email = :owner",
        ExpressionAttributeValues: { ":owner": { S: owner_email } }
    }));
}

module.exports = { createRowInDynamoDb, getUser, createNote, getNote, listNotes, deleteNote }
