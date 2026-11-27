const { CognitoIdentityProviderClient, SignUpCommand, ConfirmSignUpCommand, InitiateAuthCommand } = require("@aws-sdk/client-cognito-identity-provider");

const client = new CognitoIdentityProviderClient({ region: "us-west-2" });
const CLIENT_ID = "72skpu6p0e0mnpf535hju9t7e0";

function signUp(username, password){
    const params = {
        ClientId: CLIENT_ID,
        Username: username,
        Password: password,
        UserAttributes: [
            {
                Name: "email",
                Value: username
            }
        ]
    }

    const command = new SignUpCommand(params);
    const response = client.send(command);
    return response;
}

function confirmSignUp(username, confirmation_code){
    const params = {
        ClientId: CLIENT_ID,
        Username: username,
        ConfirmationCode: confirmation_code
    }

    const command = new ConfirmSignUpCommand(params);
    const response = client.send(command);
    return response;
}

function signIn(username, password){
    const params = {
       AuthFlow: "USER_PASSWORD_AUTH",
       AuthParameters: {
        PASSWORD: password,
        USERNAME: username
       },
       ClientId: CLIENT_ID
    }

    const command = new InitiateAuthCommand(params);
    const response = client.send(command);
    return response;
}

module.exports = {signUp, confirmSignUp, signIn}

