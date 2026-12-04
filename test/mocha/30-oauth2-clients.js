/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import * as bedrock from '@bedrock/core';
import * as helpers from './helpers.js';
import {agent} from '@bedrock/https-agent';
import {CapabilityAgent} from '@digitalbazaar/webkms-client';
import {httpClient} from '@digitalbazaar/http-client';

describe('bedrock-service-core OAuth2 clients', () => {
  let capabilityAgent;
  let config;
  before(async () => {
    const secret = '53ad64ce-8e1d-11ec-bb12-10bf48838a41';
    const handle = 'test';
    capabilityAgent = await CapabilityAgent.fromSecret({secret, handle});
    config = await helpers.createConfig({capabilityAgent, oauth2: true});
  });
  describe('register client', () => {
    it('registers a client', async () => {
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      let err;
      let result;
      try {
        result = await helpers.createOAuth2Client({
          serviceObjectId: config.id, capabilityAgent, id, name: 'My App',
          secretHash, allowedScopes: ['read:/exchanges', 'write:/exchanges']
        });
      } catch(e) {
        err = e;
      }
      assertNoError(err);
      should.exist(result);
      result.should.eql({
        client: {
          id,
          name: 'My App',
          audience: config.id,
          allowedScopes: ['read:/exchanges', 'write:/exchanges']
        }
      });
    });
    it('registers a client on another service', async () => {
      const {id: meterId} = await helpers.createMeter(
        {capabilityAgent, serviceName: 'alternative'});
      const otherConfig = await helpers.createConfig(
        {capabilityAgent, meterId, servicePath: '/alternatives'});
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      let err;
      let result;
      try {
        result = await helpers.createOAuth2Client({
          serviceObjectId: otherConfig.id, capabilityAgent, id, secretHash,
          allowedScopes: ['read:/things']
        });
      } catch(e) {
        err = e;
      }
      assertNoError(err);
      should.exist(result);
      result.client.audience.should.equal(otherConfig.id);
    });
    it('adds client storage to meter usage', async () => {
      const {id: meterId} = await helpers.createMeter(
        {capabilityAgent, serviceName: 'alternative'});
      const otherConfig = await helpers.createConfig(
        {capabilityAgent, meterId, servicePath: '/alternatives'});
      for(let i = 0; i < 2; ++i) {
        const {id, secretHash} = helpers.createOAuth2ClientCredentials();
        await helpers.createOAuth2Client({
          serviceObjectId: otherConfig.id, capabilityAgent, id, secretHash,
          allowedScopes: ['read:/things']
        });
      }
      let err;
      let result;
      try {
        const url = `${bedrock.config.server.baseUri}/test-get-usage`;
        result = await httpClient.post(url, {agent, json: {meterId}});
      } catch(e) {
        err = e;
      }
      assertNoError(err);
      should.exist(result);
      // 1 for the config, 100 from the test `addUsage`, and 1 per client
      result.data.usage.storage.should.equal(103);
    });
    it('fails to register a client with a duplicate ID', async () => {
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      await helpers.createOAuth2Client({
        serviceObjectId: config.id, capabilityAgent, id, secretHash,
        allowedScopes: ['read:/exchanges']
      });
      let err;
      let result;
      try {
        result = await helpers.createOAuth2Client({
          serviceObjectId: config.id, capabilityAgent, id, secretHash,
          allowedScopes: ['read:/exchanges']
        });
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.status.should.equal(409);
      err.data.type.should.equal('DuplicateError');
    });
    it('fails to register a client with an access token', async () => {
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      const accessToken = await helpers.getOAuth2AccessToken(
        {configId: config.id, action: 'write', target: '/'});
      let err;
      let result;
      try {
        result = await httpClient.post(`${config.id}/oauth2/clients`, {
          agent,
          headers: {authorization: `Bearer ${accessToken}`},
          json: {
            id, name: 'Test Client', secretHash,
            allowedScopes: ['read:/exchanges']
          }
        });
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.data.type.should.equal('NotAllowedError');
    });
    it('fails to register a client with another controller', async () => {
      const capabilityAgent2 = await CapabilityAgent.fromSecret(
        {secret: 's2', handle: 'h2'});
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      let err;
      let result;
      try {
        result = await helpers.createOAuth2Client({
          serviceObjectId: config.id, capabilityAgent: capabilityAgent2,
          id, secretHash, allowedScopes: ['read:/exchanges']
        });
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.data.type.should.equal('NotAllowedError');
    });
    it('fails to register a client with "write:/" scope', async () => {
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      let err;
      let result;
      try {
        result = await helpers.createOAuth2Client({
          serviceObjectId: config.id, capabilityAgent, id, secretHash,
          allowedScopes: ['write:/']
        });
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.data.type.should.equal('ValidationError');
    });
    it('fails to register a client with "read:/" scope', async () => {
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      let err;
      let result;
      try {
        result = await helpers.createOAuth2Client({
          serviceObjectId: config.id, capabilityAgent, id, secretHash,
          allowedScopes: ['read:/']
        });
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.data.type.should.equal('ValidationError');
    });
    it('fails to register a client with a ":" in its ID', async () => {
      const {secretHash} = helpers.createOAuth2ClientCredentials();
      let err;
      let result;
      try {
        result = await helpers.createOAuth2Client({
          serviceObjectId: config.id, capabilityAgent, id: 'urn:example',
          secretHash, allowedScopes: ['read:/exchanges']
        });
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.data.type.should.equal('ValidationError');
    });
    it('fails to register a client with an empty name', async () => {
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      let err;
      let result;
      try {
        result = await helpers.createOAuth2Client({
          serviceObjectId: config.id, capabilityAgent, id, name: '',
          secretHash, allowedScopes: ['read:/exchanges']
        });
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.data.type.should.equal('ValidationError');
    });
    it('fails to register a client with a name that is too long',
      async () => {
        const {id, secretHash} = helpers.createOAuth2ClientCredentials();
        let err;
        let result;
        try {
          result = await helpers.createOAuth2Client({
            serviceObjectId: config.id, capabilityAgent, id,
            name: 'a'.repeat(65), secretHash,
            allowedScopes: ['read:/exchanges']
          });
        } catch(e) {
          err = e;
        }
        should.exist(err);
        should.not.exist(result);
        err.data.type.should.equal('ValidationError');
      });
  });
  describe('get clients', () => {
    it('gets clients without their secret hashes', async () => {
      const {id: serviceObjectId} = await helpers.createConfig(
        {capabilityAgent, oauth2: true});
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      await helpers.createOAuth2Client({
        serviceObjectId, capabilityAgent, id, secretHash,
        allowedScopes: ['read:/exchanges']
      });
      let err;
      let result;
      try {
        result = await helpers.getOAuth2Clients(
          {serviceObjectId, capabilityAgent});
      } catch(e) {
        err = e;
      }
      assertNoError(err);
      should.exist(result);
      result.results.should.have.length(1);
      result.results[0].should.have.keys(['client', 'meta']);
      result.results[0].client.should.eql({
        id, name: 'Test Client', audience: serviceObjectId,
        allowedScopes: ['read:/exchanges']
      });
      result.results[0].meta.should.have.keys(['created']);
    });
    it('gets clients in the order they were registered', async () => {
      const {id: serviceObjectId} = await helpers.createConfig(
        {capabilityAgent, oauth2: true});
      const first = helpers.createOAuth2ClientCredentials();
      const second = helpers.createOAuth2ClientCredentials();
      await helpers.createOAuth2Client({
        serviceObjectId, capabilityAgent, ...first,
        allowedScopes: ['read:/exchanges']
      });
      await helpers.createOAuth2Client({
        serviceObjectId, capabilityAgent, ...second,
        allowedScopes: ['read:/exchanges']
      });
      let err;
      let result;
      try {
        result = await helpers.getOAuth2Clients(
          {serviceObjectId, capabilityAgent});
      } catch(e) {
        err = e;
      }
      assertNoError(err);
      should.exist(result);
      result.results.map(({client}) => client.id).should.eql(
        [first.id, second.id]);
    });
    it('does not get clients of another service object', async () => {
      const otherConfig = await helpers.createConfig(
        {capabilityAgent, oauth2: true});
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      await helpers.createOAuth2Client({
        serviceObjectId: config.id, capabilityAgent, id, secretHash,
        allowedScopes: ['read:/exchanges']
      });
      let err;
      let result;
      try {
        result = await helpers.getOAuth2Clients(
          {serviceObjectId: otherConfig.id, capabilityAgent});
      } catch(e) {
        err = e;
      }
      assertNoError(err);
      should.exist(result);
      result.results.should.have.length(0);
    });
    it('fails to get clients with an access token', async () => {
      const accessToken = await helpers.getOAuth2AccessToken(
        {configId: config.id, action: 'read', target: '/'});
      let err;
      let result;
      try {
        result = await httpClient.get(`${config.id}/oauth2/clients`, {
          agent,
          headers: {authorization: `Bearer ${accessToken}`}
        });
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.data.type.should.equal('NotAllowedError');
    });
  });
  describe('remove client', () => {
    it('removes a client', async () => {
      const {id: serviceObjectId} = await helpers.createConfig(
        {capabilityAgent, oauth2: true});
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      await helpers.createOAuth2Client({
        serviceObjectId, capabilityAgent, id, secretHash,
        allowedScopes: ['read:/exchanges']
      });
      let err;
      let result;
      try {
        result = await helpers.removeOAuth2Client(
          {serviceObjectId, capabilityAgent, id});
      } catch(e) {
        err = e;
      }
      assertNoError(err);
      should.exist(result);
      result.status.should.equal(204);
      const {results} = await helpers.getOAuth2Clients(
        {serviceObjectId, capabilityAgent});
      results.should.have.length(0);
    });
    it('fails to remove a client of another service object', async () => {
      const otherConfig = await helpers.createConfig(
        {capabilityAgent, oauth2: true});
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      await helpers.createOAuth2Client({
        serviceObjectId: otherConfig.id, capabilityAgent, id, secretHash,
        allowedScopes: ['read:/exchanges']
      });
      let err;
      let result;
      try {
        result = await helpers.removeOAuth2Client(
          {serviceObjectId: config.id, capabilityAgent, id});
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.status.should.equal(404);
      err.data.type.should.equal('NotFoundError');
    });
    it('fails to remove a client with an access token', async () => {
      const {id, secretHash} = helpers.createOAuth2ClientCredentials();
      await helpers.createOAuth2Client({
        serviceObjectId: config.id, capabilityAgent, id, secretHash,
        allowedScopes: ['read:/exchanges']
      });
      const accessToken = await helpers.getOAuth2AccessToken(
        {configId: config.id, action: 'write', target: '/'});
      let err;
      let result;
      try {
        result = await httpClient.delete(
          `${config.id}/oauth2/clients/${encodeURIComponent(id)}`, {
            agent,
            headers: {authorization: `Bearer ${accessToken}`}
          });
      } catch(e) {
        err = e;
      }
      should.exist(err);
      should.not.exist(result);
      err.data.type.should.equal('NotAllowedError');
    });
  });
});
