/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import * as middleware from './middleware.js';
import {asyncHandler} from '@bedrock/express';
import {clients} from '@bedrock/basic-authz-server-storage';
import cors from 'cors';
import {createOAuth2ClientBody} from '../../schemas/bedrock-service-core.js';
import {reportOperationUsage} from './metering.js';
import {createValidateMiddleware as validate} from '@bedrock/validation';

export function addRoutes({app, service}) {
  const {routePrefix} = service;
  const routes = {
    clients: `${routePrefix}/:localId/oauth2/clients`
  };

  const getConfigMiddleware = middleware.createGetConfigMiddleware({service});

  /* Note: CORS is used on all endpoints. This is safe because authorization
  uses HTTP signatures + capabilities, not cookies; CSRF is not possible. */

  // register an oauth2 client whose access tokens target the service object
  app.options(routes.clients, cors());
  app.post(
    routes.clients,
    cors(),
    validate({bodySchema: createOAuth2ClientBody}),
    getConfigMiddleware,
    // zcaps only: an oauth2 access token must not be able to create clients
    middleware.authorizeConfigZcapInvocation(),
    asyncHandler(async (req, res) => {
      const {config: {id: audience}} = req.serviceObject;
      const {id, secretHash, allowedScopes} = req.body;
      await clients.insert({
        client: {id, sequence: 0, audience, allowedScopes, secretHash}
      });
      res.json({client: {id, audience, allowedScopes}});

      // report operation usage
      reportOperationUsage({req});
    }));

  // get the oauth2 clients whose access tokens target the service object
  app.get(
    routes.clients,
    cors(),
    getConfigMiddleware,
    middleware.authorizeConfigZcapInvocation(),
    asyncHandler(async (req, res) => {
      const {config: {id: audience}} = req.serviceObject;
      const results = await clients.find({
        query: {'client.audience': audience},
        options: {
          // never return `secretHash`
          projection: {
            _id: 0,
            'client.id': 1,
            'client.audience': 1,
            'client.allowedScopes': 1,
            meta: 1
          },
          sort: {'meta.created': 1}
        }
      });
      res.json({results});
    }));
}
